// Apple's artwork CDN serves any size and format from the same path:
// .../600x600bb.jpg -> .../320x320bb.webp is ~8x smaller. Stored URLs keep the 600px JPEG
// (og:image, JSON-LD); other hosts pass through unchanged.
const APPLE_ART = /^(https:\/\/is\d+-ssl\.mzstatic\.com\/image\/thumb\/.+)\/\d+x\d+bb\.(?:jpg|jpeg|png|webp)$/;

export const coverSrc = (url, size) => {
  const match = APPLE_ART.exec(url || '');
  return match ? `${match[1]}/${size}x${size}bb.webp` : url;
};
