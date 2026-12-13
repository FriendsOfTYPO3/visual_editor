import {css} from 'lit';

/**
 * Hides the label below the breakpoint "md" of Bootstrap. Outside of the shadow DOM, the classes "d-none d-md-inline" do the same.
 * The button in the header of the module then shows only its icon. Its aria-label keeps the name of the button.
 */
export const buttonLabelStyles = css`
  @media (max-width: 767.98px) {
    .label {
      display: none;
    }
  }
`;
