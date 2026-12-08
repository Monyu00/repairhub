export interface EquipmentOption {
  id: string;
  name: string;
  code: string;
  spaceId: string;
  spaceName: string;
  buildingId: string;
  buildingName: string;
}

export type QRTargetType = "spaces" | "equipment";

export const QR_CODE_ERROR_CORRECTION = "M";
export const QR_CODE_COLOR = { dark: "#000000", light: "#ffffff" };

export interface PrintableQRItem {
  id: string;
  type: "space" | "equipment";
  title: string;
  subtitle: string;
  code?: string;
  buildingName: string;
  spaceName?: string;
  url: string;
}
