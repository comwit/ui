import * as React from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import {
  BellIcon,
  CompassIcon,
  HeartIcon,
  HouseIcon,
  MoreVerticalIcon,
  PlusIcon,
  SearchIcon,
  UserRoundIcon,
} from '@comwit/ui/icons'
import { AppBarBackButton } from '@comwit/ui-templates/app-bar'
import { BottomNav, BottomNavItem } from '@comwit/ui-templates/bottom-nav'
import {
  BottomSheet,
  BottomSheetContent,
  BottomSheetDescription,
  BottomSheetHeader,
  BottomSheetTitle,
  BottomSheetTrigger,
} from '@comwit/ui-templates/bottom-sheet'
import { Button } from '@comwit/ui-templates/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@comwit/ui-templates/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@comwit/ui-templates/dropdown-menu'
import { GlassButton } from '@comwit/ui-templates/glass'
import { Popover, PopoverContent, PopoverTrigger } from '@comwit/ui-templates/popover'
import { SegmentedControl } from '@comwit/ui-templates/segmented-control'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@comwit/ui-templates/sheet'
import { toast } from '@comwit/ui-templates/toast'

const meta = { title: 'Components/Liquid glass' } satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

/** [small controls, text panels] backdrop blur in px. `default` keeps the shipped tokens. */
const BLUR = {
  none: ['0px', '0px'],
  default: null,
  strong: ['4px', '18px'],
} as const
type Blur = keyof typeof BLUR

const PHOTOS = [
  'photo-1493246507139-91e8fad9978e',
  'photo-1500530855697-b586d89ba3ee',
  'photo-1501785888041-af3ef285b470',
]

const TABS = [
  { value: 'home', label: 'Home', icon: <HouseIcon /> },
  { value: 'explore', label: 'Explore', icon: <CompassIcon /> },
  { value: 'likes', label: 'Likes', icon: <HeartIcon /> },
  { value: 'me', label: 'Profile', icon: <UserRoundIcon /> },
]

function Backdrop({ kind }: { kind: 'photo' | 'text' }) {
  if (kind === 'text')
    return (
      <div className="space-y-3 bg-background px-5 pt-20 pb-28 text-foreground">
        {Array.from({ length: 16 }, (_, i) => (
          <p key={i} className={i % 4 === 0 ? 'text-title-lg' : 'text-body'}>
            {i % 4 === 0
              ? 'Letters behind the glass 유리 뒤의 글자'
              : 'The quick brown fox jumps over the lazy dog. 다람쥐 헌 쳇바퀴에 타고파 0123456789'}
          </p>
        ))}
      </div>
    )
  return (
    <div className="bg-background">
      {[...PHOTOS, ...PHOTOS].map((id, i) => (
        <img
          key={i}
          alt=""
          src={`https://images.unsplash.com/${id}?w=800&h=1000&fit=crop&q=80`}
          className="block h-[480px] w-full object-cover"
        />
      ))}
    </div>
  )
}

function LiquidGlassStage() {
  const [dark, setDark] = React.useState(false)
  const [blur, setBlur] = React.useState<Blur>('default')
  const [backdrop, setBackdrop] = React.useState<'photo' | 'text'>('photo')
  const [tab, setTab] = React.useState('home')
  const [liked, setLiked] = React.useState(false)
  const [screen, setScreen] = React.useState<HTMLDivElement | null>(null)

  // Menus and toasts render in a portal, so the theme and blur tokens go on the document root.
  React.useEffect(() => {
    const root = document.documentElement
    root.classList.toggle('dark', dark)
    return () => root.classList.remove('dark')
  }, [dark])
  React.useEffect(() => {
    const values = BLUR[blur]
    if (!values) return
    const root = document.documentElement
    root.style.setProperty('--glass-blur', values[0])
    root.style.setProperty('--glass-panel-blur', values[1])
    return () => {
      root.style.removeProperty('--glass-blur')
      root.style.removeProperty('--glass-panel-blur')
    }
  }, [blur])

  return (
    <div className="flex w-[375px] flex-col gap-3 text-foreground">
      <div className="flex flex-wrap items-center gap-2" data-testid="controls">
        <SegmentedControl<Blur>
          aria-label="Blur"
          value={blur}
          onValueChange={setBlur}
          options={[
            { value: 'none', label: 'No blur' },
            { value: 'default', label: 'Default' },
            { value: 'strong', label: 'Previous' },
          ]}
        />
        <Button size="sm" variant="outline" onClick={() => setDark((value) => !value)}>
          {dark ? 'Dark' : 'Light'}
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => setBackdrop((kind) => (kind === 'photo' ? 'text' : 'photo'))}
        >
          {backdrop === 'photo' ? 'Photo' : 'Text'}
        </Button>
      </div>

      <div
        ref={setScreen}
        data-testid="stage"
        className="relative h-[680px] w-full translate-x-0 overflow-hidden rounded-[36px] bg-background shadow-panel"
      >
        <div data-testid="scroller" className="h-full overflow-y-auto">
          <Backdrop kind={backdrop} />
          <BottomNav value={tab} onValueChange={setTab}>
            {TABS.map((item) => (
              <BottomNavItem key={item.value} {...item} />
            ))}
          </BottomNav>
        </div>

        <div className="absolute inset-x-3 top-3 z-appbar flex items-center justify-between">
          <AppBarBackButton onClick={() => toast('Back')} />
          <div className="flex gap-2">
            <GlassButton
              shape="circle"
              glassVariant="blur"
              shadow={false}
              className="size-11"
              aria-label="Notifications"
              onClick={() =>
                toast.success('Saved to your board', { description: 'Anyone with the link' })
              }
            >
              <BellIcon className="size-5" />
            </GlassButton>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <GlassButton
                  shape="circle"
                  glassVariant="blur"
                  shadow={false}
                  className="size-11"
                  aria-label="More"
                >
                  <MoreVerticalIcon className="size-5" />
                </GlassButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                <DropdownMenuItem>Share</DropdownMenuItem>
                <DropdownMenuItem>Add to album</DropdownMenuItem>
                <DropdownMenuItem>Move to archive</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive">Delete</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        <div className="absolute inset-x-4 bottom-24 z-appbar flex items-end justify-between gap-2">
          <div className="flex flex-wrap gap-2">
            <BottomSheet>
              <BottomSheetTrigger asChild>
                <GlassButton className="h-10 px-4 text-label font-semibold">Sheet</GlassButton>
              </BottomSheetTrigger>
              <BottomSheetContent container={screen ?? undefined}>
                <BottomSheetHeader>
                  <BottomSheetTitle>Share this photo</BottomSheetTitle>
                  <BottomSheetDescription>Choose who can open it.</BottomSheetDescription>
                </BottomSheetHeader>
                <div className="grid gap-1 px-3 pb-8">
                  {['Copy link', 'Invite people', 'Add to album', 'Download'].map((label) => (
                    <Button key={label} variant="ghost" className="justify-start">
                      {label}
                    </Button>
                  ))}
                </div>
              </BottomSheetContent>
            </BottomSheet>
            <Popover>
              <PopoverTrigger asChild>
                <GlassButton className="h-10 px-4 text-label font-semibold">Popover</GlassButton>
              </PopoverTrigger>
              <PopoverContent className="w-60" side="top">
                <p className="text-title-sm">Share this board</p>
                <p className="mt-1 text-body-sm text-soft-foreground">
                  Anyone with the link can view.
                </p>
              </PopoverContent>
            </Popover>
            <Dialog>
              <DialogTrigger asChild>
                <GlassButton className="h-10 px-4 text-label font-semibold">Dialog</GlassButton>
              </DialogTrigger>
              <DialogContent className="max-w-80">
                <DialogHeader>
                  <DialogTitle>Delete this photo?</DialogTitle>
                  <DialogDescription>You can restore it for 30 days.</DialogDescription>
                </DialogHeader>
                <Button variant="destructive">Delete</Button>
              </DialogContent>
            </Dialog>
            <Sheet>
              <SheetTrigger asChild>
                <GlassButton className="h-10 px-4 text-label font-semibold">Side</GlassButton>
              </SheetTrigger>
              <SheetContent side="right" className="w-72">
                <SheetHeader>
                  <SheetTitle>Filters</SheetTitle>
                  <SheetDescription>Pick what to show.</SheetDescription>
                </SheetHeader>
              </SheetContent>
            </Sheet>
          </div>
          <div className="flex flex-col gap-2">
            <GlassButton shape="circle" className="size-11" aria-label="Search">
              <SearchIcon className="size-5" />
            </GlassButton>
            <GlassButton
              shape="circle"
              className="size-14"
              aria-label="Like"
              aria-pressed={liked}
              onClick={() => setLiked((value) => !value)}
            >
              {liked ? <HeartIcon className="size-6" /> : <PlusIcon className="size-6" />}
            </GlassButton>
          </div>
        </div>
      </div>
    </div>
  )
}

/** Compare the blur levels on every glass part, over photos or text, in both themes. */
export const Stage: Story = { render: () => <LiquidGlassStage /> }
