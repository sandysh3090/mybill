declare module "@shared" {
  export function formatInr(paise: number): string;
  export function formatIndianDate(iso?: string): string;
  export function todayKey(date?: Date): string;
  export function projectDocument(layout: any, business: any, doc: any): any;
  export function priceDocument(doc: any): any;
  export function extractSpeech(text: string): any;
  export function parseBillText(text: string): any;
  export function suggestLayoutFromText(text: string, family: string): any;
  export function samplePreviewDoc(family: string): any;
  export function defaultLayout(family: string, businessType?: string): any;
  export function presets(family: string): any[];
  export const ACCENTS: { id: string; label: string; hex: string }[];
  export const PLANS: { id: string; name: string; pricePaise: number }[];
}
