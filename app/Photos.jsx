// The photos a customer adds to a question at checkout. `value` is {ids, later}.
// Sending photos comes with the photo uploads. Until then a customer can only say they will
// send them later, which counts as an answer, so a question that is required stops nobody.
export function AnswerPhotos({
  store,
  label,
  required,
  value = {},
  change,
  max = 3,
}) {
  return (
    <fieldset className="answerPhotos">
      <legend>
        {label}
        {!required && " (optional)"}
      </legend>
      <label className="check">
        <input
          type="checkbox"
          required={required && !value.ids?.length}
          checked={!!value.later}
          onChange={(e) =>
            change({ ids: value.ids || [], later: e.target.checked })
          }
        />
        Send it later
      </label>
    </fieldset>
  );
}
