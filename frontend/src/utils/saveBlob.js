// Hands a downloaded file (a Blob) to the browser as a download named `fileName`.
// The temporary blob: URL is released a minute later, not right after the click: the browser reads the file only after click()
// returns, and releasing it at once made larger files (Word documents) silently not download on the hosted site, while the
// smaller PDFs still did. Same delay as the other download buttons (SolutionProposal, ProposalStatusPanel).
const RELEASE_AFTER_MS = 60000;

export function saveBlob(blob, fileName) {
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.setAttribute('download', fileName);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => window.URL.revokeObjectURL(url), RELEASE_AFTER_MS);
}
