import { shareImage, shareImageSize } from "@/lib/share-image";

export const alt = "March Fitness";
export const size = shareImageSize;
export const contentType = "image/png";

export default function Image() {
  return shareImage({ title: "March Fitness", below: "Fitness challenges with friends" });
}
