import CoreVideo
import Foundation
import VideoToolbox

struct SurfaceVideoSample: Sendable {
    let codec: String
    let data: Data
    let keyFrame: Bool
    let timestampMicros: Int64
    let description: Data?
    let codedWidth: Int
    let codedHeight: Int
}

protocol SurfaceVideoEncoderEngine: AnyObject {
    func encode(pixelBuffer: CVPixelBuffer, timestampMicros: Int64, keyFrame: Bool)
    func drain() -> [SurfaceVideoSample]
    func invalidate()
}

final class VideoToolboxSurfaceEncoder: SurfaceVideoEncoderEngine, @unchecked Sendable {
    static let defaultCodec = "avc1.42001E"
    static let defaultBitRate = 2_500_000

    private let lock = NSLock()
    private let codec: String
    private var session: VTCompressionSession?
    private var pending: [SurfaceVideoSample] = []

    var isPrepared: Bool {
        lock.lock()
        defer { lock.unlock() }
        return session != nil
    }

    init(codec: String = VideoToolboxSurfaceEncoder.defaultCodec) {
        self.codec = codec
    }

    func encode(pixelBuffer: CVPixelBuffer, timestampMicros: Int64, keyFrame: Bool) {
        lock.lock()
        let currentSession = session
        lock.unlock()
        guard currentSession != nil || prepareSession(pixelBuffer: pixelBuffer) else { return }
        let targetSession = currentSession ?? lockedSession()
        guard let targetSession else { return }

        var properties: [CFString: Any] = [:]
        if keyFrame {
            properties[kVTEncodeFrameOptionKey_ForceKeyFrame] = kCFBooleanTrue
        }
        let time = CMTime(value: CMTimeValue(timestampMicros), timescale: 1_000_000)
        let status = VTCompressionSessionEncodeFrame(
            targetSession,
            imageBuffer: pixelBuffer,
            presentationTimeStamp: time,
            duration: .invalid,
            frameProperties: properties.isEmpty ? nil : properties as CFDictionary,
            sourceFrameRefcon: nil,
            infoFlagsOut: nil
        )
        guard status == noErr else {
            invalidate()
            return
        }
    }

    func drain() -> [SurfaceVideoSample] {
        lock.lock()
        defer { lock.unlock() }
        let samples = pending
        pending.removeAll()
        return samples
    }

    func invalidate() {
        lock.lock()
        let currentSession = session
        session = nil
        lock.unlock()
        guard let currentSession else { return }
        VTCompressionSessionInvalidate(currentSession)
    }

    private func lockedSession() -> VTCompressionSession? {
        lock.lock()
        defer { lock.unlock() }
        return session
    }

    private func prepareSession(pixelBuffer: CVPixelBuffer) -> Bool {
        let width = CVPixelBufferGetWidth(pixelBuffer)
        let height = CVPixelBufferGetHeight(pixelBuffer)
        var newSession: VTCompressionSession?
        let status = VTCompressionSessionCreate(
            allocator: kCFAllocatorDefault,
            width: Int32(width),
            height: Int32(height),
            codecType: kCMVideoCodecType_H264,
            encoderSpecification: nil,
            imageBufferAttributes: nil,
            compressedDataAllocator: nil,
            outputCallback: { outputCallbackOpaque, _, status, _, sampleBuffer in
                guard status == noErr, let sampleBuffer, let outputCallbackOpaque else { return }
                let encoder = Unmanaged<VideoToolboxSurfaceEncoder>
                    .fromOpaque(outputCallbackOpaque)
                    .takeUnretainedValue()
                encoder.collect(sampleBuffer: sampleBuffer)
            },
            refcon: Unmanaged.passUnretained(self).toOpaque(),
            compressionSessionOut: &newSession
        )
        guard status == noErr, let newSession else { return false }
        VTSessionSetProperty(newSession, key: kVTCompressionPropertyKey_RealTime, value: kCFBooleanTrue)
        VTSessionSetProperty(
            newSession,
            key: kVTCompressionPropertyKey_ProfileLevel,
            value: kVTProfileLevel_H264_Baseline_AutoLevel
        )
        VTSessionSetProperty(
            newSession,
            key: kVTCompressionPropertyKey_AverageBitRate,
            value: Self.defaultBitRate as CFNumber
        )
        VTSessionSetProperty(newSession, key: kVTCompressionPropertyKey_AllowFrameReordering, value: kCFBooleanFalse)
        VTCompressionSessionPrepareToEncodeFrames(newSession)
        lock.lock()
        session = newSession
        lock.unlock()
        return true
    }

    private func collect(sampleBuffer: CMSampleBuffer) {
        guard let description = CMSampleBufferGetFormatDescription(sampleBuffer) else { return }
        var sample: SurfaceVideoSample?
        if let data = Self.sampleData(from: sampleBuffer) {
            let timing = CMSampleBufferGetPresentationTimeStamp(sampleBuffer)
            let notSync = CMSampleBufferGetSampleAttachmentsArray(sampleBuffer, createIfNecessary: false)
                .map { attachments in
                    let array = attachments as? [[CFString: Any]]
                    return (array?.first?[kCMSampleAttachmentKey_NotSync] as? Bool) ?? false
                } ?? false
            sample = SurfaceVideoSample(
                codec: codec,
                data: data,
                keyFrame: !notSync,
                timestampMicros: Int64(CMTimeGetSeconds(timing) * 1_000_000),
                description: Self.avccDescription(from: description),
                codedWidth: Int(CMVideoFormatDescriptionGetDimensions(description).width),
                codedHeight: Int(CMVideoFormatDescriptionGetDimensions(description).height)
            )
        }
        guard let sample else { return }
        lock.lock()
        pending.append(sample)
        lock.unlock()
    }

    private static func sampleData(from sampleBuffer: CMSampleBuffer) -> Data? {
        guard let blockBuffer = CMSampleBufferGetDataBuffer(sampleBuffer) else { return nil }
        let length = CMBlockBufferGetDataLength(blockBuffer)
        guard length > 0 else { return nil }
        var data = Data(count: length)
        let status = data.withUnsafeMutableBytes { buffer in
            CMBlockBufferCopyDataBytes(blockBuffer, atOffset: 0, dataLength: length, destination: buffer.baseAddress!)
        }
        guard status == kCMBlockBufferNoErr else { return nil }
        return data
    }

    private static func avccDescription(from description: CMFormatDescription) -> Data? {
        guard let atoms = CMFormatDescriptionGetExtension(
            description,
            extensionKey: kCMFormatDescriptionExtension_SampleDescriptionExtensionAtoms
        ) as? [String: Any] else {
            return nil
        }
        return atoms["avcC"] as? Data
    }
}

enum SurfaceVideoPixelBuffer {
    static func make(from cgImage: CGImage, context: CGContext? = nil) -> CVPixelBuffer? {
        let width = cgImage.width
        let height = cgImage.height
        var pixelBuffer: CVPixelBuffer?
        let status = CVPixelBufferCreate(
            kCFAllocatorDefault,
            width,
            height,
            kCVPixelFormatType_32BGRA,
            [
                kCVPixelBufferCGImageCompatibilityKey: true,
                kCVPixelBufferCGBitmapContextCompatibilityKey: true
            ] as CFDictionary,
            &pixelBuffer
        )
        guard status == kCVReturnSuccess, let pixelBuffer else { return nil }
        CVPixelBufferLockBaseAddress(pixelBuffer, [])
        defer { CVPixelBufferUnlockBaseAddress(pixelBuffer, []) }
        guard let base = CVPixelBufferGetBaseAddress(pixelBuffer) else { return nil }
        let bytesPerRow = CVPixelBufferGetBytesPerRow(pixelBuffer)
        guard let drawContext = CGContext(
            data: base,
            width: width,
            height: height,
            bitsPerComponent: 8,
            bytesPerRow: bytesPerRow,
            space: CGColorSpaceCreateDeviceRGB(),
            bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue
        ) else {
            return nil
        }
        drawContext.interpolationQuality = .medium
        drawContext.draw(cgImage, in: CGRect(x: 0, y: 0, width: width, height: height))
        return pixelBuffer
    }
}
