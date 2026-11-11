
import { LoaderCircle } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import './loader.css'


export default function Loader({ label }) {
  const { t } = useTranslation()
  return (
    <div className="loader" role="status">
      <LoaderCircle className="spin" />
      <span>{label ?? t('common.loading')}</span>
    </div>
  )
}


export function ButtonSpinner() {
  return <LoaderCircle className="spin" size={16} aria-hidden="true" />
}
