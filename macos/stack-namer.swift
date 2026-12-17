// Names a stack of pull requests from their titles (one per line on stdin) with Apple's on-device model, so nothing leaves the Mac.
// Prints the name; exits 2 when the model isn't available here (no Apple Intelligence), 1 when it gave no answer.
import Foundation
import FoundationModels

let titles = String(decoding: FileHandle.standardInput.readDataToEndOfFile(), as: UTF8.self)
  .split(separator: "\n").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
guard !titles.isEmpty else { exit(1) }
guard case .available = SystemLanguageModel.default.availability else { exit(2) }
// a stuck model never holds up the server for long
DispatchQueue.global().asyncAfter(deadline: .now() + 20) { exit(1) }

do {
  let session = LanguageModelSession(
    instructions: """
      You name a stack of related pull requests with one short topic, like a folder name: 1 to 4 words, never a list, \
      no quotes, no emoji, no punctuation at the end, in the language of the titles. Answer with the topic only.
      Examples:
      Titles: Use local icons in the offer dialog; Show local icons on the estate cards; Let AnswerChip only take icons → Local icons
      Titles: Migrate the app to Svelte 5; Add Vitest coverage; Add a CI workflow; Add a PWA manifest → App modernization
      Titles: Move the bottom buttons into the page; Open select options inside the dialog → Mobile dialogs
      """)
  let answer = try await session.respond(
    to: "Pull request titles:\n" + titles.map { "- \($0)" }.joined(separator: "\n"),
    options: GenerationOptions(temperature: 0.2))
  print(answer.content)
} catch {
  exit(1)
}
