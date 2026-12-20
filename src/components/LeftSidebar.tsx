import {
  BarChart3,
  BookTemplate,
  BrainCircuit,
  Building2,
  FolderKanban,
  Network,
  ShieldCheck,
  Webhook,
} from 'lucide-react';

export type NavSection =
  | 'overview'
  | 'brain'
  | 'companies'
  | 'funnels'
  | 'builder'
  | 'templates'
  | 'integrations'
  | 'control_tower';

interface LeftSidebarProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  hasActiveFunnel: boolean;
}

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  icon: typeof BarChart3;
}> = [
  { id: 'overview', label: 'Geral', icon: BarChart3 },
  { id: 'brain', label: 'Cérebro', icon: BrainCircuit },
  { id: 'companies', label: 'Empresas', icon: Building2 },
  { id: 'funnels', label: 'Funis', icon: FolderKanban },
  { id: 'builder', label: 'Canvas', icon: Network },
  { id: 'templates', label: 'Modelos', icon: BookTemplate },
  { id: 'integrations', label: 'API/MCP', icon: Webhook },
  { id: 'control_tower', label: 'Controle', icon: ShieldCheck },
];

export function LeftSidebar({ activeSection, onSelectSection, hasActiveFunnel }: LeftSidebarProps) {
  return (
    <>
      {/* Desktop Rail */}
      <aside
        aria-label="Navegação principal"
        className="hidden md:flex w-[64px] shrink-0 bg-[#09090B] border-r border-[#D4D4D8]/12 flex-col items-center py-3 select-none z-30"
      >
        <button
          type="button"
          onClick={() => onSelectSection('overview')}
          title="VektorFunnel"
          className="w-9 h-9 rounded-[10px] bg-[#F4F4F5] text-[#09090B] flex items-center justify-center mb-5 shadow-sm hover:bg-white transition-all cursor-pointer"
        >
          <svg viewBox="0 0 24 24" className="w-[18px] h-[18px]" fill="none" stroke="currentColor" strokeWidth="2.2">
            <path d="M4 5h16l-5.5 7.2v5.3l-5 2v-7.3L4 5z" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>

        <nav className="flex flex-col items-center gap-1 w-full px-1.5 flex-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeSection === item.id;
            const disabled = item.id === 'builder' && !hasActiveFunnel;

            return (
              <button
                key={item.id}
                type="button"
                disabled={disabled}
                onClick={() => onSelectSection(item.id)}
                title={item.label}
                className={`w-full py-2 px-1 rounded-lg flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[#18181B] text-[#F4F4F5] ring-1 ring-inset ring-[#D4D4D8]/28'
                    : disabled
                      ? 'text-[#71717A]/50 cursor-not-allowed'
                      : 'text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-[#18181B]'
                }`}
              >
                <Icon className="w-[17px] h-[17px]" strokeWidth={isActive ? 2.1 : 1.75} />
                <span className={`text-[10px] leading-none whitespace-nowrap ${isActive ? 'font-semibold' : 'font-medium'}`}>
                  {item.label}
                </span>
              </button>
            );
          })}
        </nav>
      </aside>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Navegação mobile"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 h-14 bg-[#09090B]/95 backdrop-blur-md border-t border-[#D4D4D8]/12 flex items-center justify-around px-1"
      >
        {NAV_ITEMS.filter((i) => i.id !== 'templates' && i.id !== 'integrations').map((item) => {
          const Icon = item.icon;
          const isActive = activeSection === item.id;
          const disabled = item.id === 'builder' && !hasActiveFunnel;
          return (
            <button
              key={item.id}
              type="button"
              disabled={disabled}
              onClick={() => onSelectSection(item.id)}
              className={`flex flex-col items-center justify-center gap-0.5 px-2 py-1 rounded-lg text-[10px] font-medium ${
                isActive ? 'text-[#F4F4F5] font-semibold' : disabled ? 'text-[#71717A]/50' : 'text-[#A1A1AA]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span className="whitespace-nowrap">{item.label}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
}
