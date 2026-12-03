// What SvelteKit asks each app to say of its own types.

declare global {
  namespace App {
    interface PageState {
      /**
       * Who made a link that was closed when it was opened, for Play to say they aren't waiting
       * any more. It rides with the move to Play, not in Play's address, so a reload or a shared
       * address doesn't say it again.
       */
      gone?: string;
    }
  }
}

export {};
