/// <reference types="vite/client" />
import type { TermindApi } from '../shared/types';

declare global {
  interface Window {
    termind: TermindApi;
  }
}

export {};
