export interface Collection {
  /** Unique local ID (UUID v4) */
  id: string;

  /** Collection name */
  name: string;

  /** Accent color dot */
  color: string;

  /** Unix timestamp (ms) created */
  createdAt: number;

  /** Unix timestamp (ms) updated */
  updatedAt: number;

  /** Soft delete flag */
  isDeleted: boolean;
}
