import { useTranslation } from "react-i18next";
export const FilteringForm = () => {
  const { t } = useTranslation();
  return <div>{t("shared.filteringForm.hereComesTheFilters")}</div>;
};
