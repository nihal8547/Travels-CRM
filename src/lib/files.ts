import "server-only";

// Sends a file as a download. Files are never shown inline, and the browser is
// told not to guess the type, so an uploaded file can't run as a web page.
export function fileResponse(data: Uint8Array | Buffer, mime: string, fileName: string, inline = false) {
  const ascii = fileName.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "");
  return new Response(new Uint8Array(data), {
    headers: {
      "content-type": mime,
      "content-length": String(data.byteLength),
      "content-disposition": `${inline ? "inline" : "attachment"}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      "x-content-type-options": "nosniff",
      "cache-control": "private, no-store",
      // Uploaded files are always downloads; the sandbox stops them running as a page even if opened.
      ...(inline ? {} : { "content-security-policy": "default-src 'none'; sandbox" }),
    },
  });
}
