import { createContext, type ReactNode } from 'react';

/**
 * Renders a page's body for a database row opened as a side peek (Notion's
 * peek shows and edits the row page in place). Provided by the page view,
 * which owns the collaborative editor; absent where it isn't available.
 */
export const PeekBodyContext = createContext<
  ((pageId: string, editable: boolean) => ReactNode) | null
>(null);
