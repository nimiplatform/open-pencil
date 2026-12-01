import Foundation

// Read and render installed symbols through OpenPencil's existing SwiftUI implementation.
func output<T: Encodable>(_ result: T?) throws {
  try FileHandle.standardOutput.write(contentsOf: JSONEncoder().encode(result))
}

do {
  if #available(macOS 14, *) {
    if CommandLine.arguments.dropFirst() == ["catalogue"] {
      try output(catalogue())
    } else {
      let input = FileHandle.standardInput.readDataToEndOfFile()
      let request = try JSONDecoder().decode(RenderRequest.self, from: input)
      guard request.size.isFinite && request.size > 0 && request.size <= 8192 else { exit(64) }
      var icons: [String: Icon] = [:]
      for name in request.names {
        if let rendered = MainActor.assumeIsolated({ icon(name, request) }) { icons[name] = rendered }
      }
      try output(icons)
    }
  } else {
    try output(nil as Catalogue?)
  }
} catch {
  FileHandle.standardError.write(Data(error.localizedDescription.utf8))
  exit(1)
}
