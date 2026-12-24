// The copy that is stored with a trip. A browser gives the app about 5 MB, so the photo is as small
// as it can be while the odometer is still easy to read.
export const toStoredPhoto = (picture, width, height) => {
  const scale = Math.min(1, 1024 / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  canvas.getContext("2d")?.drawImage(picture, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.6);
};

// The photo for reading the odometer, and the smaller copy that is stored.
export const compressOdometerPhoto = (e) =>
  new Promise((resolve, reject) => {
    const o = new FileReader();
    o.readAsDataURL(e);
    o.onload = (a) => {
      const d = new Image();
      d.src = a.target?.result;
      d.onload = () => {
        const f = document.createElement("canvas");
        const m = 1280;
        const x = 1280;
        let d_width = d.width;
        let d_height = d.height;
        if (d_width > d_height) {
          if (d_width > m) {
            d_height *= m / d_width;
            d_width = m;
          }
        } else if (d_height > x) {
          d_width *= x / d_height;
          d_height = x;
        }
        f.width = d_width;
        f.height = d_height;
        const g = f.getContext("2d");
        g?.drawImage(d, 0, 0, d_width, d_height);
        resolve({
          photo: f.toDataURL("image/jpeg", 0.8),
          photoToStore: toStoredPhoto(f, f.width, f.height),
        });
      };
      d.onerror = (f) => reject(f);
    };
    o.onerror = (a) => reject(a);
  });

export const compressTripPhoto = (e) =>
  new Promise((resolve, reject) => {
    const o = new FileReader();
    o.readAsDataURL(e);
    o.onload = (a) => {
      const d = new Image();
      d.src = a.target?.result;
      d.onload = () => resolve(toStoredPhoto(d, d.width, d.height));
      d.onerror = (f) => reject(f);
    };
    o.onerror = (a) => reject(a);
  });
