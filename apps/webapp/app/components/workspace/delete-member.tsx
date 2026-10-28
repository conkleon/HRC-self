import { useMemo } from "react";
import type { Prisma, TeamMember } from "@prisma/client";
import { useTranslation } from "react-i18next";
import { useNavigation } from "react-router";
import { Button } from "~/components/shared/button";

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "~/components/shared/modal";

import { getHeldCustodyCount } from "~/modules/team-member/custody-count";
import { isFormProcessing } from "~/utils/form";
import { tw } from "~/utils/tw";
import { Form } from "../custom-form";
import { TrashIcon, XIcon } from "../icons/library";

export const DeleteMember = ({
  teamMember,
}: {
  teamMember: Prisma.TeamMemberGetPayload<{
    include: {
      _count: {
        select: {
          custodies: true;
          kitCustodies: true;
        };
      };
    };
  }>;
}) => {
  const { t } = useTranslation();
  const custodiesCount = useMemo(
    () => getHeldCustodyCount(teamMember._count),
    [teamMember]
  );
  return (
    <>
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button
            type="button"
            variant="link"
            data-test-id="deleteTeamMemberButton"
            className="justify-start rounded-sm  p-3 text-sm font-semibold text-gray-700 outline-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 hover:bg-slate-100 hover:text-gray-700"
            width="full"
          >
            <span className="flex items-center gap-2">
              <TrashIcon />
              {t("settings.deleteMember.delete")}
            </span>
          </Button>
        </AlertDialogTrigger>

        {custodiesCount > 0 ? (
          <UnableToDeleteMemberContent custodiesCount={custodiesCount} />
        ) : (
          <DeleteMemberContent id={teamMember.id} />
        )}
      </AlertDialog>
    </>
  );
};

const DeleteMemberContent = ({ id }: { id: TeamMember["id"] }) => {
  const { t } = useTranslation();
  const navigation = useNavigation();
  const disabled = isFormProcessing(navigation.state);

  return (
    <AlertDialogContent className="relative">
      <AlertDialogHeader className="mb-8">
        <AlertDialogTitle>
          {t("settings.deleteMember.deleteTeamMember")}
        </AlertDialogTitle>
        <AlertDialogDescription>
          {t("settings.deleteMember.afterDeletingATeamMember")}
        </AlertDialogDescription>
        <AlertDialogCancel
          asChild
          className="absolute right-5 top-5 cursor-pointer"
        >
          <XIcon />
        </AlertDialogCancel>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <Form method="post" className="w-full">
          <input type="hidden" name="teamMemberId" value={id} />
          <Button
            className={tw(
              "border-error-600 bg-error-600 hover:border-error-800 hover:bg-error-800",
              disabled ? "pointer-events-none opacity-50" : ""
            )}
            type="submit"
            width="full"
            data-test-id="confirmdeleteAssetButton"
            disabled={disabled}
            name="intent"
            value="delete"
          >
            {t("settings.deleteMember.deleteTeamMember")}
          </Button>
        </Form>
      </AlertDialogFooter>
    </AlertDialogContent>
  );
};

const UnableToDeleteMemberContent = ({
  custodiesCount,
}: {
  custodiesCount: number;
}) => {
  const { t } = useTranslation();
  return (
    <AlertDialogContent className="relative">
      <AlertDialogHeader className="mb-8">
        <AlertDialogTitle>
          {t("settings.deleteMember.unableToDeleteTeamMember")}
        </AlertDialogTitle>
        <AlertDialogDescription>
          {t("settings.deleteMember.theTeamMemberYouAre", { custodiesCount })}
        </AlertDialogDescription>
        <AlertDialogCancel
          asChild
          className="absolute right-5 top-5 cursor-pointer"
        >
          <XIcon />
        </AlertDialogCancel>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel asChild>
          <Button type="button" variant="secondary" width="full">
            {t("settings.deleteMember.close")}
          </Button>
        </AlertDialogCancel>
      </AlertDialogFooter>
    </AlertDialogContent>
  );
};
