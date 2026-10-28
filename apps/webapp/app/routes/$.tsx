import { useTranslation } from "react-i18next";
import { ErrorIcon } from "~/components/errors";
import { Button } from "~/components/shared/button";
import { appendToMetaTitle } from "~/utils/append-to-meta-title";

export const meta = () => [{ title: appendToMetaTitle("Not found") }];

export default function LayoutSplat() {
  const { t } = useTranslation();
  return (
    <div className="flex size-full h-dvh items-center justify-center">
      <div className="flex flex-col items-center text-center">
        <span className="mb-5 size-14 text-primary">
          <ErrorIcon />
        </span>
        <h2 className="mb-2">{t("shared.file.pageNotFound")}</h2>
        <p className="max-w-[550px]">{t("shared.file.weCouldntFindThePage")}</p>

        <div className=" mt-8 flex gap-3">
          <Button to="/" variant="secondary" icon="home">
            {t("shared.file.backToHome")}
          </Button>
        </div>
      </div>
    </div>
  );
}
