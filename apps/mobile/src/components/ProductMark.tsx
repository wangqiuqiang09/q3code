import { Image } from "expo-image";

import { T3_CODE_BRAND_MARK_SOURCE } from "./brandAssets";

export function ProductMark({ size }: { readonly size: number }) {
  return (
    <Image
      source={T3_CODE_BRAND_MARK_SOURCE}
      style={{ width: size, height: size }}
      accessibilityIgnoresInvertColors
    />
  );
}
