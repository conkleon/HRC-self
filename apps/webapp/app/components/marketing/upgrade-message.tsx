import { Trans, useTranslation } from "react-i18next";
import { Button } from "../shared/button";

export function UpgradeMessage() {
  const { t } = useTranslation();
  return (
    <>
      <Trans
        t={t}
        i18nKey="shared.upgradeMessage.pleaseConsider0Upgrading0"
        components={[
          <Button
            key="slot0"
            to="/account-details/subscription"
            variant="link"
            className="!m-0 !p-0"
          />,
        ]}
      />
    </>
  );
}
