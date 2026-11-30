import {
  Bluetooth,
  ChartNoAxesColumn,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  Compass,
  CreditCard,
  House,
  Info,
  Keyboard,
  type LucideIcon,
  type LucideProps,
  MapPin,
  Monitor,
  Moon,
  Pencil,
  Plus,
  ReceiptText,
  RefreshCw,
  Search,
  SearchX,
  Server,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  Target,
  Trash,
  TriangleAlert,
  Wallet,
  X,
  Zap,
} from "lucide-react";

/** Icon props: any SVG attribute plus `size` (px). Icons are decorative by default. */
export type IconProps = Omit<LucideProps, "ref"> & { size?: number };

function wrap(Icon: LucideIcon, defaultStroke = 1.9) {
  function AppIcon({ size = 24, strokeWidth = defaultStroke, ...rest }: IconProps) {
    return <Icon size={size} strokeWidth={strokeWidth} aria-hidden="true" focusable="false" {...rest} />;
  }
  AppIcon.displayName = `${Icon.displayName ?? "Lucide"}Icon`;
  return AppIcon;
}

export const HomeIcon = wrap(House);
export const CardsIcon = wrap(CreditCard);
export const WalletIcon = wrap(Wallet);
export const PayIcon = wrap(Zap);
export const HistoryIcon = wrap(ReceiptText);
export const SettingsIcon = wrap(Settings);
export const PlusIcon = wrap(Plus, 2.1);
export const ChevronLeftIcon = wrap(ChevronLeft, 2.1);
export const ChevronRightIcon = wrap(ChevronRight, 2.1);
export const ChevronDownIcon = wrap(ChevronDown, 2.1);
export const CheckIcon = wrap(Check, 2.2);
export const CheckCircleIcon = wrap(CircleCheck);
export const CloseIcon = wrap(X, 2.1);
export const SearchIcon = wrap(Search);
export const SearchOffIcon = wrap(SearchX);
export const AlertIcon = wrap(TriangleAlert);
export const InfoIcon = wrap(Info);
export const TrashIcon = wrap(Trash);
export const RefreshIcon = wrap(RefreshCw);
export const SparkleIcon = wrap(Sparkles);
export const SunIcon = wrap(Sun);
export const MoonIcon = wrap(Moon);
export const SystemIcon = wrap(Monitor);
export const BluetoothIcon = wrap(Bluetooth);
export const EditIcon = wrap(Pencil);
export const KeyboardIcon = wrap(Keyboard);
export const ReceiptIcon = wrap(ReceiptText);
export const TargetIcon = wrap(Target);
export const CompassIcon = wrap(Compass);
export const ShieldIcon = wrap(ShieldCheck);
export const ServerIcon = wrap(Server);
export const ChartIcon = wrap(ChartNoAxesColumn);
export const PinIcon = wrap(MapPin);
