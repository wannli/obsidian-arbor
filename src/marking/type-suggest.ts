import { AbstractInputSuggest } from 'obsidian';
import type { App } from 'obsidian';

/** Native anchored dropdown: browse all types on focus, filter when typing, commit on selection. */
export class TypeSuggest extends AbstractInputSuggest<string> {
  private filtering = false;
  constructor(
    app: App,
    input: HTMLInputElement,
    private readonly classes: readonly string[],
    private readonly choose: (value: string) => void,
  ) {
    super(app, input);
    input.addEventListener(
      'focus',
      () => {
        this.filtering = false;
        input.select();
      },
      true,
    );
    input.addEventListener(
      'input',
      () => {
        this.filtering = true;
      },
      true,
    );
    // Tab moves to the next form control; it must not commit a highlighted type.
    this.scope.register(null, 'Tab', () => {
      this.close();
      return true;
    });
  }
  protected getSuggestions(query: string): string[] {
    const needle = this.filtering ? query.trim().toLocaleLowerCase() : '';
    return this.classes.filter((name) => name.toLocaleLowerCase().includes(needle));
  }
  renderSuggestion(value: string, element: HTMLElement): void {
    element.textContent = value;
  }
  selectSuggestion(value: string, event: MouseEvent | KeyboardEvent): void {
    if (('isComposing' in event && event.isComposing) || !this.classes.includes(value)) return;
    this.setValue(value);
    this.close();
    this.choose(value);
  }
}
