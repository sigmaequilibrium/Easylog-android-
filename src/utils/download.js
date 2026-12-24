// Saves a text as a file on the user's device.
export const downloadFile = (name, text, type) => {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  // The browser may still be reading, and the phone may ask where to save the file.
  setTimeout(() => URL.revokeObjectURL(url), 60000);
};
