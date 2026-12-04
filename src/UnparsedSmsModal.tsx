import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Copy,
  GraduationCap,
  Lock,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { errorMessage, type EncryptedSmsClusterRecord } from "./domain";
import { translateText as uiText } from "./i18n";
import type { UnparsedSmsItem } from "./mobile/platformBridge";
import { clusterUnparsedSms } from "./sms/cluster";
import {
  encryptClusterPayload,
  generatePairingPassphrase,
  encryptedSampleReceipts,
  type EncryptedClusterPayload,
} from "./sms/e2eCrypto";

export function UnparsedSmsModal({
  items,
  busy = false,
  onDismiss,
  onDismissMany,
  onTeach,
  reviewAction,
  onUploadEncryptedClusters,
  onClose,
}: {
  items: UnparsedSmsItem[];
  busy?: boolean;
  onDismiss: (item: UnparsedSmsItem) => void;
  onDismissMany?: (items: UnparsedSmsItem[]) => Promise<void> | void;
  reviewAction?: (items: UnparsedSmsItem[]) => React.ReactNode;
  onTeach?: (items: UnparsedSmsItem[]) => void;
  onUploadEncryptedClusters?: (
    clusters: Omit<EncryptedSmsClusterRecord, "id">[],
  ) => Promise<void>;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [encryptOpen, setEncryptOpen] = useState(false);
  const [passphrase, setPassphrase] = useState(() =>
    generatePairingPassphrase(),
  );
  const [uploading, setUploading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  const clusters = useMemo(() => clusterUnparsedSms(items), [items]);

  async function handleEncryptAndUpload() {
    if (!onUploadEncryptedClusters || !clusters.length) return;
    setUploading(true);
    setErrorMsg("");
    setStatusMsg("");
    try {
      const envelopes: Omit<EncryptedSmsClusterRecord, "id">[] = [];
      for (const c of clusters) {
        const payload: EncryptedClusterPayload = {
          v: 1,
          sender: c.sender_display,
          sender_norm: c.sender_norm,
          cluster_hash: c.cluster_hash,
          count: c.count,
          newest_received_at: c.newest_received_at,
          sample_bodies: c.sample_bodies,
          sample_receipts: encryptedSampleReceipts(c.sample_bodies, c.items),
        };
        const enc = await encryptClusterPayload(payload, passphrase);
        envelopes.push({
          cluster_hash: c.cluster_hash,
          sender_norm: c.sender_norm,
          message_count: c.count,
          ...enc,
        });
      }
      await onUploadEncryptedClusters(envelopes);
      setStatusMsg(
        `Encrypted ${envelopes.length} ${envelopes.length === 1 ? "format" : "formats"} (AES-256-GCM). Open Inbox → Unparsed Formats on desktop and enter the pairing passphrase to unlock.`,
      );
    } catch (e) {
      setErrorMsg(errorMessage(e));
    } finally {
      setUploading(false);
    }
  }

  function handleDismissCluster(clusterItems: UnparsedSmsItem[]) {
    if (onDismissMany) {
      void onDismissMany(clusterItems);
      return;
    }
    for (const it of clusterItems) onDismiss(it);
  }

  return (
    <dialog
      ref={dialog}
      className="modal"
      aria-labelledby="unparsed-sms-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy && !uploading) onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy && !uploading) onClose();
      }}
    >
      <div className="modal-head">
        <div>
          <span className="eyebrow">{uiText("ON-DEVICE SMS PARSER")}</span>
          <h2 id="unparsed-sms-title">
            {uiText("Couldn't read")}{" "}
            {items.length > 0
              ? `(${clusters.length} ${clusters.length === 1 ? uiText("format") : uiText("formats")} · ${items.length})`
              : ""}
          </h2>
        </div>
        <button
          type="button"
          className="icon-button"
          aria-label={uiText("Close dialog")}
          disabled={busy || uploading}
          onClick={onClose}
        >
          <X size={21} />
        </button>
      </div>

      <div style={{ display: "grid", gap: "12px" }}>
        <div
          className="notice"
          style={{
            display: "flex",
            alignItems: "center",
            gap: "8px",
            margin: 0,
            fontSize: "0.86rem",
          }}
        >
          <ShieldCheck size={16} style={{ flexShrink: 0 }} />
          <span>
            {uiText(
              "Stored only on this device and grouped by sentence shape — teach a format once to parse all matching messages. Optionally encrypt samples (AES-256-GCM) to teach them on desktop.",
            )}
          </span>
        </div>

        {onUploadEncryptedClusters && clusters.length > 0 && (
          <div style={{ display: "grid", gap: "8px" }}>
            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <button
                type="button"
                className="secondary compact-btn"
                disabled={busy || uploading}
                onClick={() => setEncryptOpen((v) => !v)}
              >
                <Lock size={14} /> {uiText("Encrypt & send to desktop")}
              </button>
            </div>
            {encryptOpen && (
              <div
                style={{
                  border: "1px solid var(--border)",
                  borderRadius: "10px",
                  padding: "10px 12px",
                  background: "var(--surface)",
                  display: "grid",
                  gap: "8px",
                }}
              >
                <p className="muted" style={{ margin: 0, fontSize: "0.82rem" }}>
                  {uiText(
                    "Pairing passphrase (stays only on your devices — Supabase stores ciphertext only):",
                  )}
                </p>
                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                  <input
                    type="text"
                    value={passphrase}
                    onChange={(e) => setPassphrase(e.target.value)}
                    style={{
                      flex: "1 1 200px",
                      fontFamily: "var(--font-mono, ui-monospace, monospace)",
                    }}
                  />
                  <button
                    type="button"
                    className="secondary compact-btn"
                    onClick={() => {
                      void navigator.clipboard?.writeText(passphrase);
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1800);
                    }}
                  >
                    <Copy size={14} /> {copied ? uiText("Copied") : uiText("Copy")}
                  </button>
                  <button
                    type="button"
                    className="primary compact-btn"
                    disabled={busy || uploading || passphrase.trim().length < 6}
                    onClick={() => void handleEncryptAndUpload()}
                  >
                    <Upload size={14} />{" "}
                    {uploading ? uiText("Encrypting…") : uiText("Encrypt & sync")}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {errorMsg && (
          <p role="alert" className="notice" style={{ margin: 0 }}>
            {errorMsg}
          </p>
        )}
        {statusMsg && (
          <p
            role="status"
            className="notice"
            style={{
              margin: 0,
              background: "rgba(16, 185, 129, 0.1)",
              borderColor: "rgba(16, 185, 129, 0.35)",
            }}
          >
            {statusMsg}
          </p>
        )}

        {clusters.length === 0 ? (
          <div className="empty" style={{ padding: "28px 16px" }}>
            <AlertCircle size={26} />
            <h3>{uiText("All caught up")}</h3>
            <p className="muted">
              {uiText(
                "No unread messages from your linked banks are waiting here.",
              )}
            </p>
          </div>
        ) : (
          <div
            style={{
              display: "grid",
              gap: "10px",
              maxHeight: "54vh",
              overflowY: "auto",
            }}
          >
            {clusters.map((cluster) => {
              const first = cluster.items[0];
              const dateLabel = cluster.newest_received_at
                ? new Date(cluster.newest_received_at).toLocaleString("en-GB", {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  })
                : "";
              return (
                <div
                  key={cluster.cluster_hash}
                  style={{
                    border: "1px solid var(--border)",
                    borderRadius: "12px",
                    padding: "12px 14px",
                    background: "var(--surface)",
                    display: "grid",
                    gap: "8px",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: "8px",
                      flexWrap: "wrap",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "8px",
                      }}
                    >
                      <strong style={{ fontSize: "0.92rem" }}>
                        {cluster.sender_display}
                      </strong>
                      <span
                        style={{
                          fontSize: "0.74rem",
                          fontWeight: 700,
                          padding: "2px 8px",
                          borderRadius: "999px",
                          background: "var(--bg)",
                          border: "1px solid var(--border)",
                        }}
                      >
                        {cluster.count}{" "}
                        {cluster.count === 1
                          ? uiText("message")
                          : uiText("messages")}
                      </span>
                    </div>
                    <span className="muted" style={{ fontSize: "0.78rem" }}>
                      {dateLabel}
                    </span>
                  </div>
                  {cluster.sample_bodies.map((sample, sIdx) => (
                    <p
                      key={sIdx}
                      style={{
                        margin: 0,
                        fontSize: "0.85rem",
                        lineHeight: 1.45,
                        color: "var(--text)",
                        background: "var(--bg)",
                        padding: "8px 10px",
                        borderRadius: "8px",
                        fontFamily: "var(--font-mono, ui-monospace, monospace)",
                        wordBreak: "break-word",
                      }}
                    >
                      {sample}
                    </p>
                  ))}
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "flex-end",
                      flexWrap: "wrap",
                      gap: "8px",
                    }}
                  >
                    {reviewAction?.(cluster.items)}
                    <button
                      type="button"
                      className="secondary compact-btn"
                      disabled={busy || uploading}
                      onClick={() => handleDismissCluster(cluster.items)}
                    >
                      <Trash2 size={14} /> {uiText("Dismiss")}
                      {cluster.count > 1 ? ` (${cluster.count})` : ""}
                    </button>
                    {onTeach && first && (
                      <button
                        type="button"
                        className="primary compact-btn"
                        disabled={busy || uploading}
                        onClick={() => onTeach(cluster.items)}
                      >
                        <GraduationCap size={15} /> {uiText("Teach Fuloos")}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="modal-actions">
          <button
            type="button"
            className="secondary"
            disabled={busy || uploading}
            onClick={onClose}
          >
            {uiText("Close")}
          </button>
        </div>
      </div>
    </dialog>
  );
}
