// Heading of one My profile section: an icon tile, the title and a line of help text. Shared by all four sections so they look alike.
// Styled by ./profile.css (.profile-head). Rendered by ./PersonalDetails.jsx, ./NotificationSection.jsx and ./PasswordSection.jsx.

/**
 * Props: `id` – id of the title (the section points at it with aria-labelledby); `icon` – a lucide icon component;
 * `title` and `intro` – the texts.
 * Used in: the four sections of My profile.
 */
export default function ProfileSectionHead({ id, icon: Icon, title, intro }) {
  return (
    <header className="profile-head">
      <span className="profile-head-icon" aria-hidden="true">
        <Icon size={20} />
      </span>
      <div>
        <h2 id={id}>{title}</h2>
        {intro && <p>{intro}</p>}
      </div>
    </header>
  )
}
