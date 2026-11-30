'use strict';
/**
 * Produkt- und Lizenzeinstellungen.
 * Der öffentliche Schlüssel wird von `license-cli.js keygen --app …` automatisch ersetzt.
 * Vor der Veröffentlichung unbedingt eigenen Schlüssel erzeugen (siehe VERKAUF.md)!
 */
module.exports = {
  name: 'Plantboard',
  productId: 'plantboard',
  trialDays: 30,
  graceDays: 14,
  // Seite mit Preisen / Checkout
  buyUrl: 'https://plantboard.beverage-projects.com/#preise',
  // Optional: Lizenzserver für automatische Verlängerung (Cloudflare Worker), leer = aus
  licenseServer: '',
  // BEGIN-PUBKEY
  publicKey: 'MCowBQYDK2VwAyEAx1uZFYhzIcL2DVkZfjtqZLBCP5OrG4VCNXpEmIQQE3s=',
  // END-PUBKEY
};
