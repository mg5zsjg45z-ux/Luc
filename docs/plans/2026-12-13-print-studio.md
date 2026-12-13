# Luc Print Studio

Print Studio is a local, read-only planner and print feature. It uses the existing planning, task, archive, habit, nutrition and finance services without modifying the persistence or sync model.

- Thirteen templates: daily, weekly, monthly, checklist, studies, habits, finance, nutrition, review, annual, projects, notes and notebook.
- Empty, filled and hybrid planners; paper A4/A5/Letter, portrait/landscape, margins and four visual styles.
- Notebook: 7/30/90/365 days, weekly or daily pages, optional cover and mirrored binding margins.
- Studies/projects use a selected project; habits use enabled counters; nutrition uses logged meals; finance uses recorded transactions and existing due projections. Finance's tab-scoped PIN is not bypassed: only blank finance templates are available outside the protected tab.
- Completion history reads the archive only when enabled; favorites are local preferences with no task content, dates or project identifiers.
- Electron renders in a separate script-free, network-isolated window; web uses the platform print dialog. All personal text is escaped before rendering. The native PDF smoke test uses synthetic data, checks page dimensions and verifies that the final content survives pagination.

Physical printer and driver behavior still require Windows hardware verification. The current document labels are Portuguese (Brazil).
