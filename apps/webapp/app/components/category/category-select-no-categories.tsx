import { useTranslation } from "react-i18next";
import { Button } from "../shared/button";

export const CategorySelectNoCategories = () => {
  const { t } = useTranslation();
  return (
    <div>
      {t("catalog.categorySelectNoCategories.youDontSeemToHave")}{" "}
      <Button to={"/categories/new"} variant="link" className="">
        {t("catalog.categorySelectNoCategories.createYourFirstCategory")}
      </Button>
    </div>
  );
};
