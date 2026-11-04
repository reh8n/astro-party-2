import { BASE_PATH } from "@/site";

// iPad screens in CSS pixels (portrait), all at 2× scale. Used for home-screen launch images.
export const IPAD_SCREENS = [
  { name: "iPad 9.7″ · mini 5", width: 768, height: 1024 },
  { name: "iPad mini 6/7", width: 744, height: 1133 },
  { name: "iPad 10.2″", width: 810, height: 1080 },
  { name: "iPad Air 10.5″", width: 834, height: 1112 },
  { name: "iPad Air 10.9″ · iPad 10/11", width: 820, height: 1180 },
  { name: "iPad Pro 11″", width: 834, height: 1194 },
  { name: "iPad Pro 11″ (M4)", width: 834, height: 1210 },
  { name: "iPad Pro 12.9″ · Air 13″", width: 1024, height: 1366 },
  { name: "iPad Pro 13″ (M4)", width: 1032, height: 1376 },
];

export const startupImages = IPAD_SCREENS.flatMap(({ width, height }) => (["landscape", "portrait"] as const).map(orientation => {
  const [w, h] = orientation === "landscape" ? [height, width] : [width, height];
  return { url: `${BASE_PATH}/splash/ipad-${w}x${h}.png`, media: `(device-width: ${width}px) and (device-height: ${height}px) and (-webkit-device-pixel-ratio: 2) and (orientation: ${orientation})` };
}));
