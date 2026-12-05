import SwiftUI

struct ImplementationHandoverView: View {
    private var handover: AttributedString {
        guard let url = Bundle.main.url(
            forResource: "implementation-handover",
            withExtension: "md"
        ),
        let markdown = try? String(contentsOf: url, encoding: .utf8),
        let formatted = try? AttributedString(markdown: markdown) else {
            return AttributedString("The implementation handover notes are unavailable in this build.")
        }
        return formatted
    }

    var body: some View {
        ScrollView {
            Text(handover)
                .font(.system(size: 13))
                .foregroundStyle(ADTheme.textSecondary)
                .frame(maxWidth: .infinity, alignment: .leading)
                .textSelection(.enabled)
                .padding(20)
                .accessibilityIdentifier("implementation-handover-content")
        }
        .background(AirDeskBackground(intensity: 0.4))
        .navigationTitle("Implementation handover")
        .navigationBarTitleDisplayMode(.inline)
    }
}
