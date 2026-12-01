'use strict';
/**
 * Ausgabe der App. Während der öffentlichen Beta:
 *   beta: true  → verlängerte kostenlose Testphase, Hinweis „Beta“ und Feedback-Knopf statt „Kaufen“.
 * Zum Verkaufsstart: beta auf false setzen (dann gelten trialDays aus product.js).
 */
module.exports = {
  beta: true,
  trialDays: 90,
  feedbackUrl: 'https://github.com/beverage-projects/plantboard/issues/new/choose',
};
