// Hands a file that was made in the page to the browser. Safari fetches it only a moment after
// the press, and an iPhone asks first whether to save it. A file taken away too soon is then
// not saved, without a word, so it stays for a minute.
export function saveFile(name, content, type) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
