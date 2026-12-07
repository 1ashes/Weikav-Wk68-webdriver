// Minimal WebHID typings. TypeScript's DOM lib does not ship HID types yet.

interface HIDReportItem {
  reportSize: number;
  reportCount: number;
  usagePage?: number;
  usage?: number;
}

interface HIDReportInfo {
  reportId: number;
  items: HIDReportItem[];
}

interface HIDCollectionInfo {
  usagePage: number;
  usage: number;
  featureReports?: HIDReportInfo[];
  inputReports?: HIDReportInfo[];
  outputReports?: HIDReportInfo[];
  children?: HIDCollectionInfo[];
}

interface HIDDevice {
  vendorId: number;
  productId: number;
  productName: string;
  manufacturerName: string;
  serialNumber: string;
  collections: HIDCollectionInfo[];
  opened: boolean;
  open(): Promise<void>;
  close(): Promise<void>;
  sendFeatureReport(reportId: number, data: BufferSource): Promise<void>;
  receiveFeatureReport(reportId: number): Promise<DataView>;
  sendReport(reportId: number, data: BufferSource): Promise<void>;
  addEventListener(type: string, listener: (event: Event) => void): void;
  removeEventListener(type: string, listener: (event: Event) => void): void;
}

interface HIDDeviceFilter {
  vendorId?: number;
  productId?: number;
  usagePage?: number;
  usage?: number;
}

interface HID extends EventTarget {
  getDevices(): Promise<HIDDevice[]>;
  requestDevice(options: { filters: HIDDeviceFilter[] }): Promise<HIDDevice[]>;
}

interface Navigator {
  readonly hid: HID;
}
