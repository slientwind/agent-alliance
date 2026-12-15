export const pictureExtensions = [".png", ".jpg", ".jpeg"];
export function isPictureName(name: string) {
  return /\.(png|jpe?g)$/i.test(name);
}

export function pictureLimitError(files: Pick<File, "name" | "size">[]) {
  const pictures = files.filter(file => isPictureName(file.name));
  const oversized = pictures.find(file => file.size > 3 * 1024 * 1024);
  if (oversized) return `图片 ${oversized.name} 超过 3 MiB。`;
  if (pictures.length > 4 || pictures.reduce((sum, file) => sum + file.size, 0) > 6 * 1024 * 1024)
    return "一次最多附 4 张图片，合计最多 6 MiB。";
  return "";
}

export function encodeAttachment(file: File): Promise<{ name: string; data: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`无法读取 ${file.name}，请重新选择。`));
    reader.onload = () => {
      const encoded = String(reader.result);
      resolve({ name: file.name, data: encoded.slice(encoded.indexOf(",") + 1) });
    };
    reader.readAsDataURL(file);
  });
}
