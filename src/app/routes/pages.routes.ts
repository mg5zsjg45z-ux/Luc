export { ConfigPageComponent } from '../pages/config-page/config-page.component';
// Dialogs opened from always-rendered header buttons. Importing them through
// this (preloaded) barrel keeps their code with the settings page, without
// pulling other standalone feature pages into the same entry point.
export { DialogFocusSessionEditComponent } from '../features/metric/dialog-focus-session-edit/dialog-focus-session-edit.component';
export { DialogSimpleCounterEditComponent } from '../features/simple-counter/dialog-simple-counter-edit/dialog-simple-counter-edit.component';
