export type ShareState =
  | "idle"
  | "offering"
  | "waiting"
  | "approving"
  | "guest-setup"
  | "guest-init"
  | "guest-answering"
  | "guest-waiting"
  | "guest-invited"
  | "connecting"
  | "connected"
  | "recovering"
  | "denied"
  | "error";

export type MsgText = {
  kind: "text";
  id: string;
  content: string;
  secret: boolean;
  /** The connection ended before the other side confirmed this text. */
  isUnconfirmed?: boolean;
  dir: "out" | "in";
  ts: Date;
};

export type MsgFile = {
  kind: "file";
  id: string;
  name: string;
  size: number;
  mimeType: string;
  dir: "out" | "in";
  ts: Date;
  progress: number;
  blobUrl?: string;
  textPreview?: string;
};

export type ChatEntry = MsgText | MsgFile;

export type TrustedPeer = {
  id: string;
  name: string;
  /** Shared by the two devices only. Missing for a device that was saved before this existed. */
  secret?: string;
  /** The person chose to let this device in without asking. */
  autoApprove?: boolean;
};
