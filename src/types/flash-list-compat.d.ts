import '@shopify/flash-list';

declare module '@shopify/flash-list' {
  // Compatibility shim: this project uses FlashList v2 typings, which omit this
  // prop. We keep it available for layout tuning in current screens.
  interface FlashListProps<TItem> {
    estimatedItemSize?: number;
  }
}
