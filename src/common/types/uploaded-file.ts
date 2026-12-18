/** The parts of a multer memory-storage file this app uses. */
export interface UploadedImageFile {
  buffer: Buffer;
  size: number;
  mimetype: string;
  originalname: string;
}
