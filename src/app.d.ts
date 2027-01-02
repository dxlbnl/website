import type { Owner } from '@dxlbnl/canvas-auth';

// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
  namespace App {
    // interface Error {}
    interface Locals {
      /** Who is signed in. Only set below /admin/. */
      owner?: Owner;
    }
    // interface PageData {}
    // interface PageState {}
    // interface Platform {}
  }
}

export {};
