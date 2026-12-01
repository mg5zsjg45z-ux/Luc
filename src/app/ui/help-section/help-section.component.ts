import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { expandFadeAnimation } from '../animations/expand.ani';

/**
 * Short help for a section, opened with a `help-toggle-btn` placed where it
 * fits the host (section header, dialog title).
 */
@Component({
  selector: 'help-section',
  templateUrl: './help-section.component.html',
  styleUrls: ['./help-section.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  animations: [expandFadeAnimation],
})
export class HelpSectionComponent {
  readonly isShowHelp = input(false);
  /** Luc: kept so existing bindings compile; the upstream docs link is not shown. */
  readonly docsUrl = input<string>();
}
