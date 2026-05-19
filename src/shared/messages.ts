import type { TextProviderId, ImageProviderId } from './settings-schema';

export type ContentType = 'webpage' | 'subtitle' | 'image';

export interface TextBatchItem {
  id: string;
  text: string;
}

export type TranslateRequest =
  | {
      kind: 'translate-text-batch';
      contentType: 'webpage' | 'subtitle';
      requestId: string;
      items: TextBatchItem[];
      videoId?: string; // present for subtitle requests
    }
  | {
      kind: 'translate-image';
      contentType: 'image';
      requestId: string;
      dataUrl: string;
      imageBytesHashHint?: string;
    };

export interface TranslateTextResponse {
  ok: true;
  kind: 'translate-text-batch-result';
  requestId: string;
  results: { id: string; translation: string }[];
}

export interface TranslateImageResponse {
  ok: true;
  kind: 'translate-image-result';
  requestId: string;
  translation: string;
}

export interface TranslateErrorResponse {
  ok: false;
  requestId: string;
  error: string;
  providerId?: TextProviderId | ImageProviderId;
}

export interface CancelRequest {
  kind: 'cancel';
  requestId: string;
}

export interface ContextMenuTriggerImage {
  kind: 'context-menu-translate-image';
  srcUrl: string;
  tabId: number;
}

export type AnyMessage =
  | TranslateRequest
  | TranslateTextResponse
  | TranslateImageResponse
  | TranslateErrorResponse
  | CancelRequest
  | ContextMenuTriggerImage;
