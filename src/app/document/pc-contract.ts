/** Fixed, read-only operations served by the OpenPencil editor on the user's PC. */
export const PC_DESIGN_INTEGRATION = 'openpencil.documents'
export const PC_DESIGN_PICK = 'document.pick'
export const PC_DESIGN_READ = 'document.read'
export const PC_DESIGN_CLOSE = 'document.close'
export const PC_DESIGN_CHUNK_BYTES = 48 * 1024
export const PC_DESIGN_MAX_BYTES = 256 * 1024 * 1024
export interface PcDesignDocument {
  id: string
  name: string
  size: number
}
