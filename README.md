# Card Co-Pilot

Tells you which of your credit cards earns the most on a payment. Built for cards issued in India, with Expo SDK 54, React Native and TypeScript.

This is a work in progress, not a released product. Reward rates and card terms may be wrong or out of date, so check them with your bank.

## What it does

- Picks a card for a shop, an amount and a way of paying, and explains why.
- Tracks spending milestones.
- Lets you save your own reward rate, which then takes priority.
- Can read transaction messages from SMS and Gmail, if you allow it.
- Stores data on the phone in an encrypted database.

## Run it

1. Install Node 24 and run `npm ci`.
2. Copy `.env.example` to `.env` and add your own Google and Supabase settings.
3. Download the Satoshi font from https://www.fontshare.com/fonts/satoshi and put `Satoshi-Regular.ttf`, `Satoshi-Medium.ttf`, `Satoshi-Bold.ttf` and `Satoshi-Black.ttf` in `assets/fonts/`. The font files are not included here.
4. Run `npm run android` or `npm run ios`.

`npm run check` runs the types, lint and tests.

## Notes

- Personal details in the test messages have been replaced with made-up values.
- Merchant and bank names and logos belong to their owners. This project is not connected to or endorsed by any of them.
- There is no licence yet, so all rights are reserved.
