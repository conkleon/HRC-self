import type { Asset, Kit, Prisma, ReportFound, User } from "@prisma/client";
import type { TFunction } from "i18next";
import { db } from "~/database/db.server";
import { sendEmail } from "~/emails/mail.server";
import { getLocaleForEmail, getTForLocale } from "~/i18n/i18n.server";
import { getAppName } from "~/modules/branding/instance-branding";
import type { QR_SELECT_FOR_REPORT } from "~/routes/qr+/_public+/$qrId_.contact-owner";
import { ShelfError } from "~/utils/error";
import { Logger } from "~/utils/logger";
import { normalizeQrData } from "~/utils/qr";

export async function createReport({
  email,
  content,
  assetId,
  kitId,
}: Pick<ReportFound, "email" | "content"> & {
  assetId?: Asset["id"];
  kitId?: Kit["id"];
}) {
  try {
    return await db.reportFound.create({
      data: {
        email,
        content,
        ...(assetId && {
          asset: {
            connect: {
              id: assetId,
            },
          },
        }),

        ...(kitId && {
          kit: {
            connect: {
              id: kitId,
            },
          },
        }),
      },
    });
  } catch (cause) {
    throw new ShelfError({
      cause,
      message:
        "Something went wrong while creating the report. Please try again or contact support.",
      additionalData: { email, content, assetId, kitId },
      label: "Report",
    });
  }
}

/**
 * Emails a found-item report: the item's owner gets the reporter's message and
 * address, and the reporter gets a confirmation. Each email is in its
 * recipient's language. Never rejects: a failure is logged, because the report
 * itself is already saved.
 */
export async function sendReportEmails({
  ownerEmail,
  message,
  reporterEmail,
  qr,
}: {
  ownerEmail: User["email"];
  message: ReportFound["content"];
  reporterEmail: ReportFound["email"];
  qr: Prisma.QrGetPayload<{
    select: typeof QR_SELECT_FOR_REPORT;
  }>;
}) {
  const { item, type, normalizedName } = normalizeQrData(qr);
  const isUnlinked = !qr.assetId && !qr.kitId;

  /** Subject in a recipient's language: what was found. */
  const subjectIn = (t: TFunction) => {
    if (isUnlinked) return t("emails.reportFound.subjectQr");
    return type === "kit"
      ? t("emails.reportFound.subjectKit")
      : t("emails.reportFound.subjectAsset");
  };
  const sentVia = (t: TFunction) =>
    t("emails.reportFound.sentVia", { appName: getAppName() });

  try {
    const [ownerT, reporterT] = await Promise.all(
      [ownerEmail, reporterEmail].map(async (address) =>
        getTForLocale(await getLocaleForEmail(address))
      )
    );

    /** Send email to owner */
    const ownerLead = !item
      ? ownerT("emails.reportFound.ownerQr", { qrId: qr.id })
      : type === "kit"
      ? ownerT("emails.reportFound.ownerKit", { name: normalizedName })
      : ownerT("emails.reportFound.ownerAsset", { name: normalizedName });
    sendEmail({
      to: ownerEmail,
      subject: subjectIn(ownerT),
      text: `${ownerLead}\n\n| ${message}\n\n${ownerT(
        "emails.reportFound.contactAt",
        { email: reporterEmail }
      )}\n\n${sentVia(ownerT)}\n`,
    });

    /** Send email to reporter */
    const thanks = !item
      ? reporterT("emails.reportFound.reporterQr")
      : type === "kit"
      ? reporterT("emails.reportFound.reporterKit")
      : reporterT("emails.reportFound.reporterAsset");
    sendEmail({
      to: reporterEmail,
      subject: subjectIn(reporterT),
      text: `${thanks}\n\n${sentVia(reporterT)}\n`,
    });
  } catch (cause) {
    Logger.error(
      new ShelfError({
        cause,
        message: "Failed to send report emails",
        additionalData: {
          ownerEmail,
          reporterEmail,
          item,
          type,
          normalizedName,
        },
        label: "Report",
      })
    );
  }
}
