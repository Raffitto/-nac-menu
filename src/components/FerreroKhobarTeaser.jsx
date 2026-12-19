import React, { useEffect, useState } from "react";
import "./ferrero-khobar-teaser.css";

// 00:00 on 20 December in Khobar. This teaser cannot activate a menu item.
export const FERRERO_TEASER_END = Date.parse("2026-12-19T21:00:00Z");
const ASSET = "/promos/ferrero-khobar-20261219";

export default function FerreroKhobarTeaser({ isArabic }) {
  const [expired, setExpired] = useState(() => Date.now() >= FERRERO_TEASER_END);
  const [watch, setWatch] = useState(false);

  useEffect(() => {
    const delay = FERRERO_TEASER_END - Date.now();
    if (delay <= 0 || delay > 2147483647) return undefined;
    const handle = window.setTimeout(() => setExpired(true), delay);
    return () => window.clearTimeout(handle);
  }, []);

  if (expired) return null;
  const title = isArabic ? "كوكيز فيريرو روشيه المجروش" : "Crushed Ferrero Rocher Cookies";

  return (
    <aside className="nac-ferrero-teaser" aria-label={title} data-testid="ferrero-khobar-teaser">
      <div className="nac-ferrero-teaser-copy">
        <p className="nac-ferrero-teaser-badge">{isArabic ? "قريباً في ناك" : "Coming tomorrow"}</p>
        <h4>{title}</h4>
        <p>{isArabic ? "متوفر في 20 ديسمبر" : "Available 20 December"}</p>
      </div>
      {watch ? (
        <video
          className="nac-ferrero-teaser-player"
          aria-label={title}
          src={ASSET + ".mp4"}
          controls
          playsInline
          muted
          autoPlay
          preload="none"
        />
      ) : (
        <button className="nac-ferrero-teaser-play" type="button" onClick={() => setWatch(true)}>
          <img src={ASSET + ".webp"} loading="lazy" alt="" width="640" height="403" />
          <span>{isArabic ? "شاهد الفيديو · 15 ثانية" : "Watch the 15-second film"}</span>
        </button>
      )}
    </aside>
  );
}
