/* Chooses a range in the shared calendar (frontend/date-range.js) the way a person does: goes to the month and taps the day.
   install(page) adds window.pickRange(editor, first, second) to the page; the days are YYYY-MM-DD, tapped in that order. */
exports.install = page => page.evaluate(() => {
  window.pickRange = (editor, ...days) => {
    for (const day of days) {
      for (let i = 0; i < 60 && !editor.querySelector('[data-day="' + day + '"]'); i++) {
        const shown = editor.querySelector("[data-day]").dataset.day;
        editor.querySelector('[data-step="' + (day < shown ? -1 : 1) + '"]').click();
      }
      const node = editor.querySelector('[data-day="' + day + '"]');
      if (!node) throw Error("The calendar cannot reach " + day);
      node.click();
    }
  };
});
