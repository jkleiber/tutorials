/**
 * Reads a form's inputs as an object keyed by their `name`: numbers for range and
 * number inputs, booleans for checkboxes, strings for selects and radios.
 *
 * An `<output for="name">` in the form shows that input's value, using the input's
 * `data-digits` and `data-unit`. `onChange(values, name)` runs after every change;
 * a `<button type="reset">` restores the defaults and passes `name` undefined.
 */
export function bindControls(form, onChange) {
  const values = {};

  function read() {
    for (const input of form.elements) {
      if (!input.name) continue;
      if (input.type === 'checkbox') values[input.name] = input.checked;
      else if (input.type === 'radio') {
        if (input.checked) values[input.name] = input.value;
      } else if (input.type === 'range' || input.type === 'number') {
        values[input.name] = input.valueAsNumber || 0;
      } else values[input.name] = input.value;
    }
    for (const output of form.querySelectorAll('output[for]')) {
      const input = form.elements[output.htmlFor.value];
      const value = Number(values[output.htmlFor.value]);
      output.value = value.toFixed(input.dataset.digits ?? 1) + (input.dataset.unit ?? '');
    }
  }

  form.addEventListener('submit', (event) => event.preventDefault());
  form.addEventListener('input', (event) => {
    read();
    onChange(values, event.target.name);
  });
  form.addEventListener('reset', () => {
    // The browser restores the defaults after this event.
    queueMicrotask(() => setTimeout(() => (read(), onChange(values))));
  });
  read();

  return {
    values,
    /** Changes inputs from code, for example after a drag. Doesn't call onChange. */
    set(changes) {
      for (const [name, value] of Object.entries(changes)) {
        const input = form.elements[name];
        if (typeof value === 'boolean') input.checked = value;
        else input.value = value;
      }
      read();
    },
  };
}

/** Shows progress on a design goal in a `<p class="goal" role="status">`. */
export function setGoal(element, reached, message) {
  const text = `${reached ? 'Goal reached' : 'Not there yet'}: ${message}`;
  element.classList.toggle('reached', reached);
  // Only touch the text when it changes, so screen readers aren't flooded.
  if (element.textContent !== text) element.textContent = text;
}
