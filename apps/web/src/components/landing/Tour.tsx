import { tx } from '@/i18n'
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Boxes, ChevronLeft, ChevronRight, FileText, Inbox, Laptop, MapPin, MessagesSquare, Pause, PieChart, Play, RefreshCcw, UserMinus, UserRound, Users } from 'lucide-react'
import { cn } from '@/lib/utils'
import { SHOT, reducedMotion, useInView, useZoom } from './hooks'
import { ScreenCard } from './kit'

type Spot = { x: number; y: number; title: string; text: string }
type Stop = { id: string; icon: typeof Boxes; title: string; headline: string; text: string; who: string[]; shot: string; label: string; spots: Spot[] }

// Hotspot positions are percentages of the screenshot (all screens are 16:10).
const TOUR: Stop[] = [
  { id: 'dashboard', icon: PieChart, title: tx('landing:dashboard'), headline: tx('landing:whatNeedsAttentionTheMomentYou'), who: ['IT', tx('landing:managers')], shot: 'dashboard', label: tx('landing:dashboard'),
    text: tx('landing:onePageAnswersWhereAreWe'),
    spots: [
      { x: 55, y: 3.5, title: tx('landing:searchEverything'), text: tx('landing:pressKCtrlKOnAny') },
      { x: 41, y: 27, title: tx('landing:everydayJobsOneClickAway'), text: tx('landing:createAnythingAssignAssetsLendAn') },
      { x: 72, y: 47, title: tx('landing:lateBorrowsStandOut'), text: tx('landing:overdueBorrowsTurnRedNextTo') },
      { x: 58, y: 66, title: tx('landing:seeTheShapeOfIt'), text: tx('landing:assetsByTypeBusinessUnitAnd') },
      { x: 50, y: 90, title: tx('landing:repairSpend'), text: tx('landing:whatRepairsCostEachMonthOver') },
    ] },
  { id: 'assets', icon: Laptop, title: tx('landing:assets2'), headline: tx('landing:everyDeviceWhoHoldsItAnd'), who: ['IT'], shot: 'assets', label: tx('landing:assets2'),
    text: tx('landing:laptopsPhonesMonitorsAndAccessoriesIn'),
    spots: [
      { x: 52, y: 19.3, title: tx('landing:readyMadeTabs'), text: tx('landing:inUseAvailableBorrowedRepairNeeded') },
      { x: 80, y: 25.3, title: tx('landing:yourOwnViews'), text: tx('landing:filterByAnythingEvenHowOften') },
      { x: 87, y: 12.6, title: tx('landing:bringYourList'), text: tx('landing:importACSVFileOfThe') },
      { x: 51, y: 36.7, title: tx('landing:whoHasIt'), text: tx('landing:theHolderAndLocationOfEvery') },
      { x: 21.2, y: 31.5, title: tx('landing:manyAtOnce'), text: tx('landing:selectRowsToBulkEditLocation') },
    ] },
  { id: 'asset', icon: Boxes, title: tx('landing:assetHistory'), headline: tx('landing:onePageTellsAnAssetsWhole'), who: ['IT', tx('landing:auditors')], shot: 'asset-detail', label: tx('landing:assetsDellVostro3520'),
    text: tx('landing:openAnyAssetForItsDetails'),
    spots: [
      { x: 58.1, y: 16.2, title: tx('landing:qrLabels'), text: tx('landing:printALabelThatOpensThis') },
      { x: 92.6, y: 16.2, title: tx('landing:handOverOrTakeBack'), text: tx('landing:reassignClosesThePreviousHoldersPeriod') },
      { x: 86, y: 38, title: tx('landing:specifications'), text: tx('landing:fieldsFollowTheAssetTypesTemplate') },
      { x: 40.9, y: 52.8, title: tx('landing:repairsMaintenanceBorrows'), text: tx('landing:anOpenRepairMarksTheAsset') },
      { x: 71.9, y: 52.8, title: tx('landing:everyChangeByWhom'), text: tx('landing:theHistoryTabShowsWhatChanged') },
      { x: 60, y: 84, title: tx('landing:everyHandOver'), text: tx('landing:whoHadItFromWhenTo') },
    ] },
  { id: 'places', icon: MapPin, title: tx('landing:places'), headline: tx('landing:downToTheRightDrawer'), who: ['IT', 'Admin'], shot: 'lists', label: tx('landing:settingsLists'),
    text: tx('landing:describeWhereThingsAreKeptThe'),
    spots: [
      { x: 44.4, y: 23, title: tx('landing:yourOwnLists'), text: tx('landing:locationsRegionsAssetTypesBrandsVendors') },
      { x: 72, y: 30.3, title: tx('landing:addOneOrMany'), text: tx('landing:typeAPlaceOrPasteA') },
      { x: 62.8, y: 73.3, title: tx('landing:placesInsidePlaces'), text: tx('landing:asManyLayersAsYouNeed') },
      { x: 90, y: 57, title: tx('landing:growItAnyTime'), text: tx('landing:addInsideAPlaceRenameIt') },
    ] },
  { id: 'together', icon: MessagesSquare, title: tx('landing:tasksAndComments'), headline: tx('landing:sayWhatNeedsDoingRightWhere'), who: [tx('landing:everyone')], shot: 'discussion', label: tx('landing:assetsDellVostro3520Discussion'),
    text: tx('landing:commentOnAnAssetPersonRenewal'),
    spots: [
      { x: 40.5, y: 65.1, title: tx('landing:mentionPeopleAndTeams'), text: tx('landing:typeAndANameTheyGet') },
      { x: 94.6, y: 58.8, title: tx('landing:handOutATask'), text: tx('landing:pickWhatToDoUpdateAdd') },
      { x: 65.2, y: 80.5, title: tx('landing:tickItOff'), text: tx('landing:anyoneOnTheTeamCanFinish') },
      { x: 24, y: 85.9, title: tx('landing:replyToAComment'), text: tx('landing:answersStayTogetherUnderTheComment') },
      { x: 64.4, y: 16.2, title: tx('landing:addThePaperwork'), text: tx('landing:uploadAnInvoiceOrWarrantyFrom') },
    ] },
  { id: 'inbox', icon: Inbox, title: tx('landing:inbox'), headline: tx('landing:everythingWaitingForYouInOne'), who: [tx('landing:everyone')], shot: 'inbox', label: tx('landing:inbox'),
    text: tx('landing:messagesThatMentionYouOrOne'),
    spots: [
      { x: 38, y: 44, title: tx('landing:whoNeedsYou'), text: tx('landing:eachMessageNamesTheItemIt') },
      { x: 80, y: 44, title: tx('landing:whatToDoByWhen'), text: tx('landing:yourTasksAndYourTeamsTasks') },
      { x: 94.6, y: 12.7, title: tx('landing:askSomeoneElse'), text: tx('landing:giveAPersonOrATeam') },
      { x: 67.4, y: 19.3, title: tx('landing:whatGotDone'), text: tx('landing:finishedTasksStayListedSoYou') },
    ] },
  { id: 'renewals', icon: RefreshCcw, title: tx('landing:renewals'), headline: tx('landing:whatRenewsNextAndWhatRenews'), who: ['IT', tx('landing:finance')], shot: 'renewals', label: tx('landing:renewalsReminders'),
    text: tx('landing:licensesSubscriptionsAndDomainsOnOne'),
    spots: [
      { x: 30, y: 22.5, title: tx('landing:nothingSlipsBy'), text: tx('landing:overdueDueThisWeekAndDue') },
      { x: 89, y: 22.5, title: tx('landing:autoRenewalsMarked'), text: tx('landing:itemsThatRenewByThemselvesAre') },
      { x: 81, y: 44.3, title: tx('landing:timelineOrTable'), text: tx('landing:lookAWeekAMonthOr') },
      { x: 75, y: 54.3, title: tx('landing:reminderStatus'), text: tx('landing:seeWhenTheNextTelegramReminder') },
      { x: 91.5, y: 54.3, title: tx('landing:renewInOneClick'), text: tx('landing:recordTheNewDateTheHistory') },
    ] },
  { id: 'people', icon: Users, title: tx('landing:people2'), headline: tx('landing:everyoneWhoCanHoldAnAsset'), who: ['IT', 'HR'], shot: 'employees', label: tx('landing:employees'),
    text: tx('landing:oneDirectoryFeedsEveryPickerIn'),
    spots: [
      { x: 77.2, y: 12.7, title: tx('landing:sharedAccountsAndUnits'), text: tx('landing:switchToSharedAccountsSuchAs') },
      { x: 31.6, y: 19.3, title: tx('landing:activeAndResigned'), text: tx('landing:peopleWhoLeftStayOnRecord') },
      { x: 29.1, y: 36.7, title: tx('landing:openAPerson'), text: tx('landing:theirAssetsBorrowsLicenseSeatsAnd') },
      { x: 48.3, y: 36.7, title: tx('landing:severalUnits'), text: tx('landing:aPersonCanBelongToMore') },
      { x: 84.5, y: 25.3, title: tx('landing:importPeople'), text: tx('landing:bringYourStaffListFromA') },
    ] },
  { id: 'person', icon: UserRound, title: tx('landing:onePerson'), headline: tx('landing:seeWhatSomeoneHoldsBeforeThey'), who: ['IT', 'HR'], shot: 'employee-detail', label: tx('landing:employeesFatimaAhmed'),
    text: tx('landing:openAnyoneToSeeTheirDevices'),
    spots: [
      { x: 52, y: 54.1, title: tx('landing:takeOneThingBack'), text: tx('landing:unassignReturnsASingleAssetThe') },
      { x: 33, y: 29.9, title: tx('landing:whatTheyHadBefore'), text: tx('landing:everyAssetThePersonHeldIn') },
      { x: 51.1, y: 29.9, title: tx('landing:licenseSeats'), text: tx('landing:theSoftwareSeatsInTheirName') },
      { x: 93.7, y: 20.1, title: tx('landing:someoneIsLeaving'), text: tx('landing:offboardReturnsEverythingClosesBorrowsAnd') },
      { x: 73.2, y: 20.1, title: tx('landing:addThePaperwork'), text: tx('landing:uploadAHandOverFormOr') },
    ] },
  { id: 'quick', icon: UserMinus, title: tx('landing:quickActions'), headline: tx('landing:onboardingAndOffboardingInMinutes'), who: ['IT', 'HR'], shot: 'quick-actions', label: tx('landing:quickActions'),
    text: tx('landing:theJobsPeopleDoEveryWeek'),
    spots: [
      { x: 30, y: 19.3, title: tx('landing:threeEverydayFlows'), text: tx('landing:quickAssignReassignAndOffboarding') },
      { x: 53, y: 30.5, title: tx('landing:pickAPerson'), text: tx('landing:searchTheDirectoryByName') },
      { x: 21.2, y: 50, title: tx('landing:tickTheAssets'), text: tx('landing:onlyFreeAssetsAreListedWith') },
      { x: 92.5, y: 30.5, title: tx('landing:assignThemAllAtOnce'), text: tx('landing:everyAssignmentLandsInEachAssets') },
    ] },
  { id: 'reports', icon: FileText, title: tx('landing:reports'), headline: tx('landing:theNumbersFinanceAndAuditorsAsk'), who: [tx('landing:finance'), tx('landing:managers')], shot: 'reports', label: tx('landing:reports'),
    text: tx('landing:readyMadeReportsForInventoryWho'),
    spots: [
      { x: 25.7, y: 19.8, title: tx('landing:pickAReport'), text: tx('landing:assetInventoryWhoHoldsWhatRenewal') },
      { x: 88.6, y: 28.2, title: tx('landing:totalsAtAGlance'), text: tx('landing:countsAndPurchaseValueForWhatever') },
      { x: 83.5, y: 46.8, title: tx('landing:costAndWarranty'), text: tx('landing:everyRowWithItsHolderStatus') },
      { x: 95.5, y: 19.8, title: tx('landing:takeItWithYou'), text: tx('landing:onProDownloadAnyReportAs') },
    ] },
]
const SPOT_MS = 3200

function Hotspot({ spot, n, active, onPick }: { spot: Spot; n: number; active: boolean; onPick: () => void }) {
  const left = spot.x > 58, up = spot.y > 62
  return (
    <div className="absolute" style={{ left: `${spot.x}%`, top: `${spot.y}%` }}>
      <button type="button" onClick={(e) => { e.stopPropagation(); onPick() }} aria-label={`${n}. ${spot.title}`} aria-pressed={active}
        className={cn('relative -ml-3.5 -mt-3.5 flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold shadow-lift ring-2 ring-[#ffffff] transition-transform',
          active ? 'scale-110 bg-primary text-primary-foreground' : 'bg-[#111827] text-[#ffffff] hover:scale-110')}>
        {active && <span className="absolute inset-0 animate-ping rounded-full bg-primary opacity-50 motion-reduce:hidden" />}
        <span className="relative">{n}</span>
      </button>
      {active && (
        <div className={cn('pointer-events-none absolute z-10 hidden w-60 rounded-xl border bg-white p-3 text-left shadow-pop sm:block animate-pop-in',
          left ? 'right-5' : 'left-5', up ? 'bottom-3' : 'top-3')}>
          <p className="text-sm font-semibold text-gray-900">{spot.title}</p>
          <p className="mt-1 text-xs leading-relaxed text-gray-600">{spot.text}</p>
        </div>
      )}
    </div>
  )
}

/** Product tour: each screen has numbered hotspots. It plays by itself while on screen until someone takes over. */
export function Tour() {
  const onOpen = useZoom()
  const [ref, visible] = useInView<HTMLDivElement>()
  const [stop, setStop] = useState(0)
  const [spot, setSpot] = useState(0)
  const [playing, setPlaying] = useState(() => !reducedMotion())
  const item = TOUR[stop]
  const go = useCallback((s: number, p = 0) => { setStop((s + TOUR.length) % TOUR.length); setSpot(p) }, [])
  useEffect(() => {
    if (!playing || !visible) return
    const t = window.setTimeout(() => {
      if (spot + 1 < TOUR[stop].spots.length) setSpot(spot + 1)
      else go(stop + 1)
    }, SPOT_MS)
    return () => window.clearTimeout(t)
  }, [playing, visible, stop, spot, go])
  const take = (fn: () => void) => { setPlaying(false); fn() }
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowRight') take(() => go(stop + 1))
    if (e.key === 'ArrowLeft') take(() => go(stop - 1))
  }

  return (
    <div ref={ref} onKeyDown={onKey}>
      <div className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-3 sm:mx-0 sm:flex-wrap sm:justify-center sm:px-0" role="tablist" aria-label={tx('landing:productTour')}>
        {TOUR.map((t, i) => (
          <button key={t.id} type="button" role="tab" aria-selected={i === stop} onClick={() => take(() => go(i))}
            className={cn('relative flex shrink-0 items-center gap-2 overflow-hidden rounded-full border px-4 py-2 text-sm font-medium transition-colors',
              i === stop ? 'border-primary/40 bg-primary/10 text-primary' : 'bg-white text-gray-600 hover:text-gray-900')}>
            <t.icon className="h-4 w-4" />{t.title}
            {i === stop && playing && visible && (
              <span key={`${stop}-${spot}`} className="absolute inset-x-0 bottom-0 h-0.5 origin-left bg-primary [animation:tour-progress_3.2s_linear]" />
            )}
          </button>
        ))}
      </div>

      <div className="mt-6 grid gap-8 lg:grid-cols-[1fr_22rem]">
        <figure key={item.id} className="self-start animate-page-in">
          <ScreenCard>
          <div className="relative cursor-zoom-in" onClick={() => onOpen(SHOT(item.shot), tx('landing:screenOf', { title: item.title }))} title={tx('landing:clickToSeeItFullSize')}>
            <img src={SHOT(item.shot)} alt={tx('landing:screenOf', { title: item.title })} loading="lazy" decoding="async" className="block aspect-[16/10] w-full rounded-t-[15px] object-cover object-top" />
            {item.spots.map((s, i) => <Hotspot key={s.title} spot={s} n={i + 1} active={i === spot} onPick={() => take(() => setSpot(i))} />)}
          </div>
          <figcaption className="border-t px-4 py-2.5 text-xs text-gray-500">{item.label}</figcaption>
          </ScreenCard>
        </figure>

        <div className="flex flex-col">
          <div className="flex items-center gap-2 text-sm text-gray-500">
            <span className="tabular-nums">{stop + 1} / {TOUR.length}</span>
            <span className="ml-auto flex gap-1">
              <button type="button" onClick={() => setPlaying(!playing)} className="rounded-lg border bg-white p-2 text-gray-600 hover:text-gray-900" aria-label={playing ? tx('landing:pauseTheTour') : tx('landing:playTheTour')}>
                {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              </button>
              <button type="button" onClick={() => take(() => go(stop - 1))} className="rounded-lg border bg-white p-2 text-gray-600 hover:text-gray-900" aria-label={tx('landing:previousScreen')}><ChevronLeft className="h-4 w-4" /></button>
              <button type="button" onClick={() => take(() => go(stop + 1))} className="rounded-lg border bg-white p-2 text-gray-600 hover:text-gray-900" aria-label={tx('landing:nextScreen')}><ChevronRight className="h-4 w-4" /></button>
            </span>
          </div>
          <h3 key={`h-${item.id}`} className="mt-4 text-2xl font-semibold tracking-tight text-gray-900 animate-page-in">{item.headline}</h3>
          <p className="mt-3 text-sm leading-relaxed text-gray-600">{item.text}</p>
          <p className="mt-4 flex flex-wrap items-center gap-1.5 text-xs text-gray-500">{tx('landing:usedBy')}
            {item.who.map((w) => <span key={w} className="rounded-full bg-gray-100 px-2 py-0.5 font-medium text-gray-700">{w}</span>)}
          </p>
          <ol className="mt-5 space-y-1">
            {item.spots.map((s, i) => (
              <li key={s.title}>
                <button type="button" onClick={() => take(() => setSpot(i))} onMouseEnter={() => { if (!playing) setSpot(i) }}
                  className={cn('flex w-full gap-3 rounded-xl px-3 py-2.5 text-left transition-colors', i === spot ? 'bg-white shadow-soft ring-1 ring-primary/30' : 'hover:bg-white')}>
                  <span className={cn('mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold', i === spot ? 'bg-primary text-primary-foreground' : 'bg-gray-200 text-gray-600')}>{i + 1}</span>
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-gray-900">{s.title}</span>
                    {i === spot && <span className="mt-0.5 block text-xs leading-relaxed text-gray-600 lg:hidden xl:block">{s.text}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ol>
          <Link to="/signup" className="mt-6 inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline">{tx('landing:tryItWithYourOwnData')}<ArrowRight className="h-4 w-4" /></Link>
        </div>
      </div>
    </div>
  )
}
