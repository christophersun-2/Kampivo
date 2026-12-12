"use client";

import { useState } from "react";
import { PhotoIcon } from "@/components/icons";

export function ListingGallery({ images, title }: { images: string[]; title: string }) {
  const [active, setActive] = useState(0);

  if (images.length === 0) {
    return (
      <div className="gallery">
        <div className="gallery-main">
          <div className="placeholder">
            <PhotoIcon />
            <span>No photo provided</span>
          </div>
        </div>
      </div>
    );
  }

  const current = images[Math.min(active, images.length - 1)];

  return (
    <div className="gallery">
      <div className="gallery-main">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`/api/files/${current}`} alt={title} />
      </div>
      {images.length > 1 && (
        <div className="gallery-thumbs">
          {images.map((key, index) => (
            <button
              key={key}
              type="button"
              onClick={() => setActive(index)}
              aria-current={index === active}
              aria-label={`Show photo ${index + 1} of ${images.length}`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/api/files/${key}`} alt="" loading="lazy" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
