/**
 * Self-Service Browse Lists
 *
 * The browse page's screens once a volunteer has unlocked the phone and said
 * who they are: a bar naming them, two tabs ("Available" and "Your items"),
 * and in each tab a list of kits and single items with one big Take or Return
 * button per row. A quantity-tracked item's row also asks how many: how many
 * to take, or how many came back. Tapping a row's name or picture opens the
 * item's or kit's own page for a signed-in member (`linkToPages`), and a
 * details dialog otherwise (picture, description, where it lives, since when
 * it is held, and a kit's contents); a kit's chevron shows what is inside it
 * in place. Rows
 * show a thumbnail when the item or kit has a picture, and an icon
 * otherwise. The Available tab searches as the volunteer types and
 * filters by kind, location and category; every choice lives in the URL, so
 * the server builds each list and the back button works.
 *
 * Laid out for phones first: rows wrap long names instead of cutting them,
 * buttons are at least 44px tall, and inputs use 16px text so iOS does not
 * zoom in on focus. Presentational only; every form posts to the route's
 * action, which re-checks everything on the server.
 *
 * @see {@link file://./../../routes/self-service+/$token.tsx}
 * @see {@link file://./self-custody-steps.tsx}
 */
import { useEffect, useRef, useState } from "react";
import type { FormEvent, MouseEvent } from "react";
import { ChevronDown, Package } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  Form,
  Link,
  useLocation,
  useNavigation,
  useSubmit,
} from "react-router";

import Input from "~/components/forms/input";
import { AssetsIcon } from "~/components/icons/library";
import { Dialog, DialogPortal } from "~/components/layout/dialog";
import { Button } from "~/components/shared/button";
import { DateS } from "~/components/shared/date";
import { useDisabled } from "~/hooks/use-disabled";
import { tw } from "~/utils/tw";
import { ReturnNoteField, VehicleOdometerField } from "./self-custody-steps";

/** A row of either list: a single item or a kit. */
export type BrowseItem = {
  kind: "item" | "kit";
  id: string;
  title: string;
  locationName: string | null;
  categoryName: string | null;
  /** Active items in the kit; null for a single item. */
  itemCount: number | null;
  /**
   * For a quantity-tracked item: free units on the Available tab, units held
   * on "Your items", and whether it is consumable (one-way). Null otherwise.
   */
  units: { count: number; oneWay: boolean } | null;
  /**
   * What a kit holds: its active items by name, with the kit's share of
   * units for a quantity-tracked one. Null for a single item.
   */
  contents:
    | {
        id: string;
        title: string;
        quantity: number | null;
        imageUrl: string | null;
      }[]
    | null;
  /** Thumbnail to show, or null for none (an icon shows instead). */
  imageUrl: string | null;
  /** Full-size picture for the details view; falls back to the thumbnail. */
  fullImageUrl?: string | null;
  /** The item's or kit's description, shown in the details view. */
  description?: string | null;
  /**
   * When the volunteer took it, on "Your items" only. A string once the
   * loader has serialized it.
   */
  heldSince?: string | Date | null;
  /** Vehicle profile on a single item, for the odometer prompt. */
  vehicle?: { unit: string; currentOdometer: number | null } | null;
};

/** One page of offered entries, as the loader sends it. */
export type BrowseItemsPage = {
  items: BrowseItem[];
  page: number;
  totalPages: number;
  totalCount: number;
};

/** The two tabs: what can be taken, and what the volunteer holds. */
export type BrowseTab = "take" | "mine";

/** The volunteer's narrowing of the Available tab, as the URL carries it. */
type BrowseListFilters = {
  query: string;
  kind: "all" | "item" | "kit";
  locationId: string | null;
  categoryId: string | null;
};

/** The locations and categories the Available tab can filter by. */
export type BrowseFilterOptions = {
  locations: { id: string; name: string }[];
  categories: { id: string; name: string }[];
};

/** How long typing pauses before the list reloads. */
const SEARCH_DEBOUNCE_MS = 300;

/** Choices of the kind filter, in display order, with their label keys. */
const KIND_OPTIONS: { value: BrowseListFilters["kind"]; labelKey: string }[] = [
  { value: "all", labelKey: "custody.browseLists.kindAll" },
  { value: "item", labelKey: "custody.browseLists.kindItems" },
  { value: "kit", labelKey: "custody.browseLists.kindKits" },
];

/** No filter at all: the Available tab as first opened. */
const NO_FILTERS: BrowseListFilters = {
  query: "",
  kind: "all",
  locationId: null,
  categoryId: null,
};

/** Whether the volunteer has narrowed the list in any way. */
function isFiltered(filters: BrowseListFilters) {
  return (
    filters.query !== "" ||
    filters.kind !== "all" ||
    filters.locationId !== null ||
    filters.categoryId !== null
  );
}

/**
 * The search string for a view of the page, keeping who the volunteer is.
 * Defaults are left out so links stay short.
 */
function listSearch({
  memberId,
  tab,
  filters = NO_FILTERS,
  page = 1,
}: {
  memberId: string;
  tab: BrowseTab;
  filters?: BrowseListFilters;
  page?: number;
}) {
  const params = new URLSearchParams({ member: memberId });
  if (tab === "mine") params.set("tab", "mine");
  if (filters.query) params.set("q", filters.query);
  if (filters.kind !== "all") params.set("kind", filters.kind);
  if (filters.locationId) params.set("location", filters.locationId);
  if (filters.categoryId) params.set("category", filters.categoryId);
  if (page > 1) params.set("page", String(page));
  return `?${params.toString()}`;
}

/**
 * Names the volunteer the page acts for. The phone remembers them; "Not you?"
 * posts intent `forget`, which clears that and goes back to choosing a name.
 *
 * @param props.name - The chosen volunteer
 */
export function VolunteerBar({ name }: { name: string }) {
  const { t } = useTranslation();
  const disabled = useDisabled();
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-gray-200 bg-gray-50 px-4 py-3 text-left">
      <p className="min-w-0 break-words text-gray-700">
        {t("custody.browseLists.youAre")} <strong>{name}</strong>
      </p>
      <Form method="post">
        <input type="hidden" name="intent" value="forget" />
        <Button type="submit" variant="link" disabled={disabled}>
          {t("custody.browseLists.notYou")}
        </Button>
      </Form>
    </div>
  );
}

/**
 * The two tabs, as links so each is its own URL. Switching keeps the
 * Available tab's filters.
 *
 * @param props.tab - The open tab
 * @param props.offeredCount - Entries in the Available tab, as filtered
 * @param props.mineCount - Kits and items the volunteer holds
 */
export function ListTabs({
  memberId,
  tab,
  filters,
  offeredCount,
  mineCount,
}: {
  memberId: string;
  tab: BrowseTab;
  filters: BrowseListFilters;
  offeredCount: number;
  mineCount: number;
}) {
  const { t } = useTranslation();
  const tabs: { id: BrowseTab; label: string; count: number }[] = [
    {
      id: "take",
      label: t("custody.browseLists.available"),
      count: offeredCount,
    },
    { id: "mine", label: t("custody.browseLists.yourItems"), count: mineCount },
  ];
  return (
    <nav
      aria-label={t("custody.browseLists.lists")}
      className="mb-4 grid grid-cols-2 gap-1 rounded-lg border border-gray-200 bg-gray-50 p-1"
    >
      {tabs.map(({ id, label, count }) => {
        const current = id === tab;
        return (
          <Button
            key={id}
            variant="link"
            to={listSearch({ memberId, tab: id, filters })}
            aria-current={current ? "page" : undefined}
            className={tw(
              "flex min-h-[44px] w-full max-w-full items-center justify-center gap-2 rounded-md px-3 text-[15px] font-semibold no-underline hover:no-underline",
              current
                ? "bg-white text-gray-900 shadow-sm"
                : "text-gray-600 hover:text-gray-900"
            )}
          >
            {label}
            <span
              className={tw(
                "rounded-full px-2 py-0.5 text-xs",
                current
                  ? "bg-primary-50 text-primary-700"
                  : "bg-gray-200 text-gray-700"
              )}
            >
              {count}
            </span>
          </Button>
        );
      })}
    </nav>
  );
}

/**
 * The square in front of a row: the picture when there is one, otherwise an
 * icon that tells a kit from a single item. A picture that fails to load (an
 * expired or removed file) falls back to the icon. Decorative: the row's
 * title names the item.
 *
 * @param props.size - "row" for a list row, "small" for a kit's contents,
 *   "large" for the details view
 */
function Thumbnail({
  kind,
  imageUrl,
  size = "row",
}: {
  kind: BrowseItem["kind"];
  imageUrl: string | null;
  size?: "row" | "small" | "large";
}) {
  const [failed, setFailed] = useState(false);
  const box =
    size === "large" ? "size-24" : size === "row" ? "size-10" : "size-8";
  const icon =
    size === "large" ? "size-10" : size === "row" ? "size-5" : "size-4";

  if (imageUrl && !failed) {
    return (
      <img
        src={imageUrl}
        alt=""
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
        className={tw(box, "shrink-0 rounded-md bg-gray-100 object-cover")}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className={tw(
        box,
        "flex shrink-0 items-center justify-center rounded-md",
        kind === "kit"
          ? "bg-primary-50 text-primary-700"
          : "bg-gray-100 text-gray-600"
      )}
    >
      {kind === "kit" ? (
        <Package className={icon} />
      ) : (
        <AssetsIcon className={icon} />
      )}
    </span>
  );
}

/**
 * How many units a quantity-tracked row takes or returns, posted as `units`.
 * Starts at 1 to take, and at everything held to return, so a quick tap never
 * records units as used up.
 */
function UnitsField({
  item,
  units,
  intent,
  hintId,
}: {
  item: BrowseItem;
  units: NonNullable<BrowseItem["units"]>;
  intent: "take" | "return";
  hintId: string | undefined;
}) {
  const { t } = useTranslation();
  const id = `units-${intent}-${item.id}`;
  // A consumable's whole hold ends on return, so nothing coming back is valid.
  const min = intent === "return" && units.oneWay ? 0 : 1;
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-xs font-medium text-gray-700">
        {intent === "take"
          ? t("custody.browseLists.howMany")
          : t("custody.browseLists.back")}
      </label>
      <input
        id={id}
        name="units"
        type="number"
        inputMode="numeric"
        required
        min={min}
        max={units.count}
        step={1}
        defaultValue={intent === "take" ? 1 : units.count}
        aria-describedby={hintId}
        className="min-h-[44px] w-20 rounded-[4px] border border-gray-300 bg-white px-2 text-[16px] text-gray-900 shadow focus:border-primary-300 focus:outline-none focus:ring-2 focus:ring-primary-100"
      />
    </div>
  );
}

/** Classes of a row's opener, whether it renders as a link or a button. */
const ROW_OPENER_CLASSES =
  "group -m-1 flex min-h-[44px] min-w-0 flex-1 items-center gap-3 rounded p-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-300";

/** The signed-in page of a row: the asset's overview, or the kit's page. */
function pagePath(item: BrowseItem) {
  return item.kind === "kit"
    ? `/kits/${item.id}`
    : `/assets/${item.id}/overview`;
}

/**
 * One kit or item with its action button, which posts `intent`, the target
 * (`kitId` or `assetId`) and the volunteer. A quantity-tracked item also
 * posts `units` (see {@link UnitsField}), and a return can carry a note for
 * staff, rendered under the row and tied to the form by its id.
 *
 * @param props.linkToPages - Whether the name and picture link to the item's
 *   or kit's page; otherwise they open {@link ItemDetailsDialog}
 */
function ItemRow({
  item,
  memberId,
  intent,
  label,
  disabled,
  linkToPages,
}: {
  item: BrowseItem;
  memberId: string;
  intent: "take" | "return";
  label: string;
  disabled: boolean;
  linkToPages: boolean;
}) {
  const { t } = useTranslation();
  const details = [
    item.kind === "kit"
      ? t("custody.selfCustodySteps.kitOfItems", { count: item.itemCount })
      : null,
    item.units
      ? intent === "take"
        ? t("custody.browseLists.unitsAvailable", { count: item.units.count })
        : t("custody.browseLists.youHaveUnits", { count: item.units.count })
      : null,
    item.locationName,
    item.categoryName,
  ].filter((detail): detail is string => Boolean(detail));
  const usedHint =
    item.units?.oneWay && intent === "return"
      ? t("custody.browseLists.usedHint")
      : null;
  const hintId = usedHint ? `units-hint-${item.id}` : undefined;
  // Only a kit with something in it can be opened.
  const contents = item.contents?.length ? item.contents : null;
  const [open, setOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const contentsId = `kit-contents-${intent}-${item.id}`;
  const formId = `${intent}-${item.kind}-${item.id}`;
  // What the row's opener (a link or a button) shows: picture, name, facts.
  const summary = (
    <>
      <Thumbnail kind={item.kind} imageUrl={item.imageUrl} />
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 break-words font-medium text-gray-900 group-hover:text-primary-700">
          {item.title}
          <span className="sr-only">
            {" "}
            {t("custody.browseLists.showDetails")}
          </span>
        </span>
        {details.length > 0 ? (
          <span className="mt-0.5 flex flex-wrap gap-x-3 text-sm text-gray-600">
            {details.map((detail) => (
              <span key={detail} className="break-words">
                {detail}
              </span>
            ))}
          </span>
        ) : null}
      </span>
    </>
  );

  return (
    <li className="flex flex-wrap items-center gap-3 rounded-lg border border-gray-200 bg-white p-3 text-left">
      {linkToPages ? (
        <Link
          to={pagePath(item)}
          className={tw(ROW_OPENER_CLASSES, "no-underline")}
        >
          {summary}
        </Link>
      ) : (
        <button
          type="button"
          onClick={() => setDetailsOpen(true)}
          aria-haspopup="dialog"
          className={ROW_OPENER_CLASSES}
        >
          {summary}
        </button>
      )}
      {contents ? (
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          aria-controls={open ? contentsId : undefined}
          aria-label={
            open
              ? t("custody.browseLists.hideWhatIsInThis")
              : t("custody.browseLists.showWhatIsInThis")
          }
          className="flex size-11 shrink-0 items-center justify-center rounded text-gray-500 hover:text-primary-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-300"
        >
          <ChevronDown
            aria-hidden="true"
            className={tw("size-4 transition-transform", open && "rotate-180")}
          />
        </button>
      ) : null}
      <Form
        id={formId}
        method="post"
        className="ml-auto flex shrink-0 items-end gap-2"
      >
        <input type="hidden" name="intent" value={intent} />
        <input
          type="hidden"
          name={item.kind === "kit" ? "kitId" : "assetId"}
          value={item.id}
        />
        <input type="hidden" name="teamMemberId" value={memberId} />
        {item.kind === "item" && item.vehicle ? (
          <VehicleOdometerField
            vehicle={item.vehicle}
            idPrefix={formId}
            className="w-28"
          />
        ) : null}
        {item.units ? (
          <UnitsField
            item={item}
            units={item.units}
            intent={intent}
            hintId={hintId}
          />
        ) : null}
        <Button
          type="submit"
          variant={intent === "take" ? "primary" : "secondary"}
          disabled={disabled}
          aria-label={`${label} ${item.title}`}
          className="min-h-[44px] min-w-[84px] justify-center"
        >
          {label}
        </Button>
      </Form>
      {usedHint ? (
        <p id={hintId} className="w-full basis-full text-sm text-gray-600">
          {usedHint}
        </p>
      ) : null}
      {intent === "return" ? (
        <ReturnNoteField
          idPrefix={formId}
          form={formId}
          className="w-full basis-full"
        />
      ) : null}
      {contents && open ? (
        <KitContentsList
          id={contentsId}
          title={item.title}
          contents={contents}
          className="w-full basis-full"
        />
      ) : null}
      {detailsOpen ? (
        <ItemDetailsDialog
          item={item}
          intent={intent}
          details={details}
          onClose={() => setDetailsOpen(false)}
        />
      ) : null}
    </li>
  );
}

/**
 * What a kit holds, each item with its picture and, for a quantity-tracked
 * one, the kit's share of units.
 */
function KitContentsList({
  id,
  title,
  contents,
  className,
}: {
  id?: string;
  title: string;
  contents: NonNullable<BrowseItem["contents"]>;
  className?: string;
}) {
  const { t } = useTranslation();
  return (
    <ul
      id={id}
      aria-label={t("custody.browseLists.in", { title })}
      className={tw(
        "divide-y divide-gray-100 rounded-md border border-gray-100 bg-gray-50 px-3",
        className
      )}
    >
      {contents.map((content) => (
        <li
          key={content.id}
          className="flex items-center gap-3 py-2 text-sm text-gray-700"
        >
          <Thumbnail kind="item" imageUrl={content.imageUrl} size="small" />
          <span className="min-w-0 flex-1 break-words">{content.title}</span>
          {content.quantity !== null ? (
            <span className="shrink-0 tabular-nums text-gray-600">
              × {content.quantity}
            </span>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/**
 * The details of one row, opened from its name or picture: a larger picture,
 * the facts the row lists, the vehicle's odometer, since when the volunteer
 * holds it, its description and a kit's contents. Read-only: taking and
 * returning stay on the row.
 *
 * @param props.item - The row to describe
 * @param props.intent - The row's list: "take" for Available, "return" for
 *   the volunteer's own
 * @param props.details - The row's summary facts, already translated
 * @param props.onClose - Closes the dialog
 */
function ItemDetailsDialog({
  item,
  intent,
  details,
  onClose,
}: {
  item: BrowseItem;
  intent: "take" | "return";
  details: string[];
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const headingId = `details-${intent}-${item.kind}-${item.id}`;
  const contents = item.contents?.length ? item.contents : null;
  const picture = item.fullImageUrl ?? item.imageUrl;

  return (
    <DialogPortal>
      <Dialog
        open
        onClose={onClose}
        className="md:max-w-lg"
        title={
          <h2
            id={headingId}
            className="min-w-0 break-words pt-2 text-lg font-semibold text-gray-900"
          >
            {item.title}
          </h2>
        }
      >
        <div
          role="group"
          aria-labelledby={headingId}
          className="flex flex-col gap-4 px-6 pb-6 text-left text-sm text-gray-700"
        >
          <Thumbnail kind={item.kind} imageUrl={picture} size="large" />

          {details.length > 0 ? (
            <p className="flex flex-wrap gap-x-3 text-gray-600">
              {details.map((detail) => (
                <span key={detail} className="break-words">
                  {detail}
                </span>
              ))}
            </p>
          ) : null}

          {item.heldSince || item.vehicle ? (
            <dl className="grid grid-cols-[auto,1fr] gap-x-4 gap-y-1">
              {item.heldSince ? (
                <>
                  <dt className="font-medium text-gray-900">
                    {t("custody.browseLists.heldSince")}
                  </dt>
                  <dd>
                    <DateS date={item.heldSince} includeTime />
                  </dd>
                </>
              ) : null}
              {item.vehicle ? (
                <>
                  <dt className="font-medium text-gray-900">
                    {t("custody.browseLists.odometer")}
                  </dt>
                  <dd>
                    {item.vehicle.currentOdometer !== null
                      ? t("custody.browseLists.odometerValue", {
                          value: item.vehicle.currentOdometer,
                          unit: t(`assets.vehicle.units.${item.vehicle.unit}`),
                        })
                      : t("custody.browseLists.noReadingYet")}
                  </dd>
                </>
              ) : null}
            </dl>
          ) : null}

          {item.description ? (
            <section>
              <h3 className="mb-1 font-medium text-gray-900">
                {t("custody.browseLists.description")}
              </h3>
              <p className="whitespace-pre-wrap break-words">
                {item.description}
              </p>
            </section>
          ) : null}

          {contents ? (
            <section>
              <h3 className="mb-1 font-medium text-gray-900">
                {t("custody.browseLists.whatIsInThisKit")}
              </h3>
              <KitContentsList title={item.title} contents={contents} />
            </section>
          ) : null}

          <div className="flex justify-end">
            <Button type="button" variant="secondary" onClick={onClose}>
              {t("custody.browseLists.close")}
            </Button>
          </div>
        </div>
      </Dialog>
    </DialogPortal>
  );
}

/** A list of rows, all with the same action. */
function Rows({
  items,
  memberId,
  intent,
  label,
  linkToPages,
}: {
  items: BrowseItem[];
  memberId: string;
  intent: "take" | "return";
  label: string;
  linkToPages: boolean;
}) {
  const disabled = useDisabled();
  return (
    <ul className="flex flex-col gap-2">
      {items.map((item) => (
        <ItemRow
          key={`${item.kind}-${item.id}`}
          item={item}
          memberId={memberId}
          intent={intent}
          label={label}
          disabled={disabled}
          linkToPages={linkToPages}
        />
      ))}
    </ul>
  );
}

/**
 * The kits and items the volunteer holds, each with Return.
 *
 * @param props.items - What they hold that they can return here
 * @param props.memberId - The volunteer's team member id
 * @param props.linkToPages - Link each row to its item or kit page, for a
 *   signed-in member; otherwise a row opens a details dialog
 */
export function MyItems({
  items,
  memberId,
  linkToPages = false,
}: {
  items: BrowseItem[];
  memberId: string;
  linkToPages?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <section aria-labelledby="my-items" className="text-left">
      <h2 id="my-items" className="sr-only">
        {t("custody.browseLists.yourItems")}
      </h2>
      {items.length === 0 ? (
        <p className="py-6 text-center text-gray-600">
          {t("custody.browseLists.youHaveNoItemsRight")}
        </p>
      ) : (
        <Rows
          items={items}
          memberId={memberId}
          intent="return"
          label={t("custody.browseLists.return")}
          linkToPages={linkToPages}
        />
      )}
    </section>
  );
}

/** Classes shared by the filter dropdowns; 16px text keeps iOS from zooming. */
const SELECT_CLASSES =
  "w-full rounded-[4px] border border-gray-300 bg-white px-3 py-2 text-[16px] text-gray-900 shadow focus:border-primary-300 focus:outline-none focus:ring-2 focus:ring-primary-100";

/**
 * Search box and filters of the Available tab. Every change reloads the list
 * through a GET of the same page: dropdowns and the kind switch at once,
 * typing after a short pause. Each reload replaces the history entry, so the
 * back button leaves the list instead of stepping through keystrokes.
 */
function OfferedFilters({
  memberId,
  filters,
  options,
}: {
  memberId: string;
  filters: BrowseListFilters;
  options: BrowseFilterOptions;
}) {
  const { t } = useTranslation();
  const submit = useSubmit();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    []
  );

  /** Reloads the list with the form's current values, from page 1. */
  function reload(form: HTMLFormElement) {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    void submit(form, { replace: true, preventScrollReset: true });
  }

  function handleChange(event: FormEvent<HTMLFormElement>) {
    const form = event.currentTarget;
    const field = event.target as HTMLInputElement;
    if (field.name !== "q") {
      reload(form);
      return;
    }
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => reload(form), SEARCH_DEBOUNCE_MS);
  }

  /** Empties every field in place, then reloads, so nothing goes stale. */
  function clearFilters(event: MouseEvent<HTMLButtonElement>) {
    const { form } = event.currentTarget;
    if (!form) return;
    for (const field of Array.from(form.elements)) {
      if (field instanceof HTMLInputElement && field.name === "q") {
        field.value = "";
      } else if (field instanceof HTMLInputElement && field.name === "kind") {
        field.checked = field.value === "all";
      } else if (field instanceof HTMLSelectElement) {
        field.value = "";
      }
    }
    reload(form);
  }

  return (
    <Form
      method="get"
      role="search"
      aria-label={t("custody.browseLists.searchAvailableItems")}
      onChange={handleChange}
      className="mb-4 flex flex-col gap-3"
    >
      <input type="hidden" name="member" value={memberId} />
      <Input
        label={t("custody.browseLists.searchByName")}
        hideLabel
        placeholder={t("custody.browseLists.searchByName")}
        name="q"
        type="search"
        icon="search"
        autoComplete="off"
        enterKeyHint="search"
        defaultValue={filters.query}
      />

      <fieldset>
        <legend className="sr-only">{t("custody.browseLists.show")}</legend>
        <div className="grid grid-cols-3 gap-1 rounded-lg border border-gray-200 bg-gray-50 p-1">
          {KIND_OPTIONS.map(({ value, labelKey }) => (
            <label
              key={value}
              className="flex min-h-[40px] cursor-pointer items-center justify-center rounded-md text-sm font-medium text-gray-600 has-[:checked]:bg-white has-[:checked]:text-gray-900 has-[:checked]:shadow-sm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary-300"
            >
              <input
                type="radio"
                name="kind"
                value={value}
                defaultChecked={filters.kind === value}
                className="sr-only"
              />
              {t(labelKey)}
            </label>
          ))}
        </div>
      </fieldset>

      {options.locations.length > 0 || options.categories.length > 0 ? (
        <div className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-2">
          {options.locations.length > 0 ? (
            <label className="flex flex-col gap-1 text-sm font-medium text-gray-700">
              {t("custody.browseLists.location")}
              <select
                name="location"
                defaultValue={filters.locationId ?? ""}
                className={SELECT_CLASSES}
              >
                <option value="">{t("custody.browseLists.anyLocation")}</option>
                {options.locations.map((location) => (
                  <option key={location.id} value={location.id}>
                    {location.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {options.categories.length > 0 ? (
            <label className="flex flex-col gap-1 text-sm font-medium text-gray-700">
              {t("custody.browseLists.category")}
              <select
                name="category"
                defaultValue={filters.categoryId ?? ""}
                className={SELECT_CLASSES}
              >
                <option value="">{t("custody.browseLists.anyCategory")}</option>
                {options.categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </div>
      ) : null}

      {isFiltered(filters) ? (
        <Button
          type="button"
          variant="link"
          onClick={clearFilters}
          className="self-start"
        >
          {t("custody.browseLists.clearSearchAndFilters")}
        </Button>
      ) : null}
    </Form>
  );
}

/**
 * The kits and items offered for self-service: live search and filters, one
 * page of rows each with Take, and links to the other pages.
 *
 * @param props.list - The current page
 * @param props.filters - The current search and filters
 * @param props.options - Locations and categories to filter by
 * @param props.memberId - The volunteer's team member id
 * @param props.linkToPages - Link each row to its item or kit page, for a
 *   signed-in member; otherwise a row opens a details dialog
 */
export function OfferedItems({
  list,
  filters,
  options,
  memberId,
  linkToPages = false,
}: {
  list: BrowseItemsPage;
  filters: BrowseListFilters;
  options: BrowseFilterOptions;
  memberId: string;
  linkToPages?: boolean;
}) {
  const { t } = useTranslation();
  const navigation = useNavigation();
  const { pathname } = useLocation();
  // A search, filter or page change of this list; not a take, whose
  // revalidation the row buttons already show as disabled.
  const reloading =
    navigation.state === "loading" &&
    navigation.formMethod !== "POST" &&
    navigation.location.pathname === pathname;

  return (
    <section aria-labelledby="offered-items" className="text-left">
      <h2 id="offered-items" className="sr-only">
        {t("custody.browseLists.availableToTake")}
      </h2>

      <OfferedFilters memberId={memberId} filters={filters} options={options} />

      <p
        aria-live="polite"
        className={tw(
          "mb-2 text-sm text-gray-600",
          reloading && "animate-pulse"
        )}
      >
        {reloading
          ? t("custody.browseLists.updating")
          : t("custody.browseLists.results", { count: list.totalCount })}
      </p>

      <div className={tw(reloading && "opacity-60 transition-opacity")}>
        {list.items.length === 0 ? (
          <p className="py-6 text-center text-gray-600">
            {isFiltered(filters)
              ? t("custody.browseLists.nothingAvailableMatchesYourSearch")
              : t("custody.browseLists.nothingIsAvailableToTake")}
          </p>
        ) : (
          <Rows
            items={list.items}
            memberId={memberId}
            intent="take"
            label={t("custody.browseLists.take")}
            linkToPages={linkToPages}
          />
        )}
      </div>

      {list.totalPages > 1 ? (
        <nav
          aria-label={t("custody.browseLists.pages")}
          className="mt-4 flex items-center justify-between gap-2"
        >
          {list.page > 1 ? (
            <Button
              variant="secondary"
              className="min-h-[44px]"
              to={listSearch({
                memberId,
                tab: "take",
                filters,
                page: list.page - 1,
              })}
            >
              {t("custody.browseLists.previous")}
            </Button>
          ) : (
            <span />
          )}
          <p className="text-sm text-gray-600">
            {t("custody.browseLists.pageOf", {
              page: list.page,
              totalPages: list.totalPages,
            })}
          </p>
          {list.page < list.totalPages ? (
            <Button
              variant="secondary"
              className="min-h-[44px]"
              to={listSearch({
                memberId,
                tab: "take",
                filters,
                page: list.page + 1,
              })}
            >
              {t("custody.browseLists.next")}
            </Button>
          ) : (
            <span />
          )}
        </nav>
      ) : null}
    </section>
  );
}
