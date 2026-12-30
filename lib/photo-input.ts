// Keep uploads below the 16 MB server-action limit, including multipart data.
export const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
export const ACCEPT_PHOTO = "image/jpeg,image/png,image/webp,image/avif";
export const PHOTO_REQUIREMENTS = "Choose a JPEG, PNG, WebP or AVIF up to 10 MB.";

export function validPhoto(file: unknown): file is File {
  return (
    file instanceof File &&
    file.size > 0 &&
    file.size <= MAX_PHOTO_BYTES &&
    ACCEPT_PHOTO.split(",").includes(file.type)
  );
}
