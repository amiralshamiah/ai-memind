// Memind glasses proof of concept: who is in the photo from the glasses?
// On the phone only (Apple Vision): the largest face is cut out and compared with the photos of the close
// people who consented. Vision's image feature print is a general image descriptor, not a face-recognition
// model, so this is good enough to test the pipeline end to end, not for production.

import CoreGraphics
import Foundation
import ImageIO
import Vision

struct FaceReference: Sendable {
  let id: String
  let name: String
  let photo: Data
}

struct FaceMatch: Sendable {
  let id: String
  let name: String
  let distance: Float
}

enum FaceMatcher {
  /// All references, nearest first. Empty when no face is found in the query photo.
  static func rank(query: Data, references: [FaceReference]) async -> (faceFound: Bool, matches: [FaceMatch]) {
    await Task.detached(priority: .userInitiated) {
      rankSync(query: query, references: references)
    }.value
  }

  private static func rankSync(query: Data, references: [FaceReference]) -> (faceFound: Bool, matches: [FaceMatch]) {
    guard let queryPrint = facePrint(query) else { return (false, []) }
    var out: [FaceMatch] = []
    for ref in references {
      guard let refPrint = facePrint(ref.photo) else { continue }
      var distance: Float = 0
      do {
        try queryPrint.computeDistance(&distance, to: refPrint)
        out.append(FaceMatch(id: ref.id, name: ref.name, distance: distance))
      } catch {
        continue
      }
    }
    return (true, out.sorted { $0.distance < $1.distance })
  }

  private static func cgImage(_ data: Data) -> CGImage? {
    guard let source = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
    // a thumbnail with the EXIF orientation applied, so faces are upright
    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceThumbnailMaxPixelSize: 1280,
    ]
    return CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
  }

  /// Feature print of the largest face, or nil when there is no face.
  private static func facePrint(_ data: Data) -> VNFeaturePrintObservation? {
    guard let image = cgImage(data) else { return nil }
    let faces = VNDetectFaceRectanglesRequest()
    do {
      try VNImageRequestHandler(cgImage: image, options: [:]).perform([faces])
    } catch {
      return nil
    }
    guard
      let face = (faces.results ?? []).max(by: {
        $0.boundingBox.width * $0.boundingBox.height < $1.boundingBox.width * $1.boundingBox.height
      })
    else { return nil }

    let width = CGFloat(image.width)
    let height = CGFloat(image.height)
    // Vision's rectangle starts bottom-left; CGImage cropping starts top-left
    let box = VNImageRectForNormalizedRect(face.boundingBox, image.width, image.height)
    let padded = box.insetBy(dx: -box.width * 0.2, dy: -box.height * 0.2)
      .intersection(CGRect(x: 0, y: 0, width: width, height: height))
    let flipped = CGRect(x: padded.minX, y: height - padded.maxY, width: padded.width, height: padded.height)
    guard let crop = image.cropping(to: flipped) else { return nil }

    let print = VNGenerateImageFeaturePrintRequest()
    do {
      try VNImageRequestHandler(cgImage: crop, options: [:]).perform([print])
    } catch {
      return nil
    }
    return print.results?.first
  }
}
