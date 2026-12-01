import { useEffect, useState } from "react";

export function UserAvatar({
  avatarUrl,
  initials,
  accent = "#147a56",
  size = 38,
  alt = "Profile avatar",
  className = "",
}: {
  avatarUrl?: string | null;
  initials: string;
  accent?: string;
  size?: number;
  alt?: string;
  className?: string;
}) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [avatarUrl]);

  const showImg = Boolean(avatarUrl) && !imgFailed;
  const fontSize = Math.max(11, Math.round(size * 0.36));

  return (
    <span
      className={`fuloos-user-avatar ${className}`.trim()}
      style={{
        width: size,
        height: size,
        fontSize,
        background: showImg ? "var(--surface-2, #edf1ef)" : `${accent}22`,
        color: accent,
        borderColor: showImg ? "var(--line, rgba(15, 30, 22, 0.12))" : `${accent}44`,
      }}
    >
      {showImg ? (
        <img
          src={avatarUrl!}
          alt={alt}
          onError={() => setImgFailed(true)}
          draggable={false}
        />
      ) : (
        <span>{initials}</span>
      )}
    </span>
  );
}
