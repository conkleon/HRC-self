import { Trans, useTranslation } from "react-i18next";
import { CustomerPortalForm } from "./customer-portal-form";

export function UnpaidInvoiceBanner() {
  const { t } = useTranslation();
  return (
    <div
      role="alert"
      className="-mx-4 bg-error-600 px-4 py-3 text-center text-sm text-white"
    >
      <Trans
        t={t}
        i18nKey="settings.unpaidInvoiceBanner.youHaveAnUnpaidInvoice"
        components={[
          <CustomerPortalForm
            key="slot0"
            buttonText={t(
              "settings.unpaidInvoiceBanner.updateYourPaymentMethod"
            )}
            className="inline"
            buttonProps={{
              variant: "link",
              className:
                "font-semibold text-white underline hover:text-white/80",
            }}
          />,
        ]}
      />
    </div>
  );
}
