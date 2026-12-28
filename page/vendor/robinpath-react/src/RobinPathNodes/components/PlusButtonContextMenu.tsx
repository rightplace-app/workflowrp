import React, { useEffect, useRef, useState, useMemo } from 'react';
import { FiPlus, FiClipboard } from 'react-icons/fi';
import { VscSearch, VscClose } from 'react-icons/vsc';
import type { RecentNodeItem } from './NodeContextMenu';
import type { NodeClipboard } from '../atoms';
import { usePortalPositionOffset } from '../contexts/PortalContext';
import { useRobinPathOps } from '../contexts/RobinPathOpsContext';

function fuzzyMatch(text: string, search: string): boolean {
  if (!search) return true;
  const searchLower = search.toLowerCase();
  const textLower = text.toLowerCase();
  let searchIndex = 0;
  for (let i = 0; i < textLower.length; i++) {
    if (textLower[i] === searchLower[searchIndex]) {
      searchIndex++;
      if (searchIndex === searchLower.length) return true;
    }
  }
  return false;
}

export interface PlusButtonContextMenuProps {
  position: { x: number; y: number };
  recentNodes: RecentNodeItem[];
  clipboard?: NodeClipboard;
  onOpenAddMode: () => void;
  onAddNode: (moduleName: string, methodName: string) => void;
  onPaste?: () => void;
  onClose: () => void;
}

export const PlusButtonContextMenu: React.FC<PlusButtonContextMenuProps> = ({
  position,
  recentNodes,
  clipboard,
  onOpenAddMode,
  onAddNode,
  onPaste,
  onClose,
}) => {
  const portalOffset = usePortalPositionOffset();
  const { moduleLookup } = useRobinPathOps();
  const menuRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [searchTerm, setSearchTerm] = useState('');

  // Get modules from the lookup (built from installedModules)
  const modules = useMemo(() => {
    return moduleLookup.getAvailableCommands().modules;
  }, [moduleLookup]);

  // Focus search input on mount
  useEffect(() => {
    if (searchInputRef.current) {
      searchInputRef.current.focus();
    }
  }, []);

  // Search results
  const searchResults = useMemo(() => {
    if (!searchTerm || !searchTerm.trim()) {
      return { modules: [], methods: [] };
    }

    const matchedModules = modules.filter(
      (mod) =>
        fuzzyMatch(mod.name, searchTerm) ||
        (mod.description && fuzzyMatch(mod.description, searchTerm))
    );

    const matchedMethods: any[] = [];
    modules.forEach((mod) => {
      const info = moduleLookup.getModuleInfo(mod.name);
      if (info && info.methods) {
        info.methods.forEach((method: string) => {
          const fullName = `${mod.name}.${method}`;
          if (
            fuzzyMatch(method, searchTerm) ||
            fuzzyMatch(fullName, searchTerm)
          ) {
            matchedMethods.push({
              name: method,
              moduleName: mod.name,
              fullName: fullName,
            });
          }
        });
      }
    });

    return { modules: matchedModules, methods: matchedMethods };
  }, [searchTerm, modules]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };

    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [onClose]);

  // Adjust position to keep menu in viewport
  useEffect(() => {
    if (menuRef.current) {
      const menu = menuRef.current;
      const rect = menu.getBoundingClientRect();
      const viewportWidth = window.innerWidth;
      const viewportHeight = window.innerHeight;

      if (rect.right > viewportWidth) {
        menu.style.left = `${position.x - rect.width}px`;
      }
      if (rect.bottom > viewportHeight) {
        menu.style.top = `${position.y - rect.height}px`;
      }
    }
  }, [position]);

  const hasRecentNodes = recentNodes.length > 0;
  const hasSearchResults = searchResults.methods.length > 0 || searchResults.modules.length > 0;

  return (
    <div
      ref={menuRef}
      className="comp-rp-context-menu comp-rp-plus-button-context-menu"
      style={{
        position: 'absolute',
        left: position.x - portalOffset.x,
        top: position.y - portalOffset.y,
        zIndex: 10000,
        pointerEvents: 'auto',
      }}
    >
      <div className="comp-rp-context-menu__content">
        {/* Paste Button - shown when clipboard has content */}
        {clipboard && onPaste && (
          <button
            className="comp-rp-context-menu__item comp-rp-context-menu__paste-btn"
            onClick={() => {
              onPaste();
              onClose();
            }}
          >
            <FiClipboard className="comp-rp-context-menu__icon" />
            <span>Paste</span>
            <span className="comp-rp-context-menu__module">
              {clipboard.nodeType}
            </span>
          </button>
        )}

        {/* Search Input */}
        <div className="comp-rp-context-menu__search-container">
          <VscSearch className="comp-rp-context-menu__search-icon" />
          <input
            ref={searchInputRef}
            type="text"
            placeholder="Search modules & methods..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="comp-rp-context-menu__search-input"
          />
          {searchTerm && (
            <button
              className="comp-rp-context-menu__search-clear"
              onClick={() => setSearchTerm('')}
            >
              <VscClose />
            </button>
          )}
        </div>

        {/* Search Results */}
        {searchTerm && hasSearchResults && (
          <>
            {searchResults.methods.length > 0 && (
              <>
                <div className="comp-rp-context-menu__submenu-section-label" style={{ borderTop: 'none', marginTop: 0, paddingTop: '6px' }}>
                  Matched Methods
                </div>
                {searchResults.methods.slice(0, 8).map((method) => (
                  <button
                    key={method.fullName}
                    className="comp-rp-context-menu__item"
                    onClick={() => onAddNode(method.moduleName, method.name)}
                  >
                    <span>{method.name}</span>
                    <span className="comp-rp-context-menu__module">{method.moduleName}</span>
                  </button>
                ))}
              </>
            )}
          </>
        )}

        {/* No results message */}
        {searchTerm && !hasSearchResults && (
          <div className="comp-rp-context-menu__no-results">
            No matching methods found
          </div>
        )}

        {/* Add New button - shown when not searching */}
        {!searchTerm && (
          <button
            className="comp-rp-context-menu__item comp-rp-context-menu__add-new-btn"
            onClick={onOpenAddMode}
          >
            <FiPlus className="comp-rp-context-menu__icon" />
            <span>Add New...</span>
          </button>
        )}

        {/* Recently Used - shown when not searching */}
        {!searchTerm && hasRecentNodes && (
          <>
            <div className="comp-rp-context-menu__submenu-section-label" style={{ borderTop: 'none', marginTop: 0, paddingTop: '6px' }}>
              Recently Used
            </div>
            {recentNodes.map((node) => (
              <button
                key={node.nodeType}
                className="comp-rp-context-menu__item"
                onClick={() => onAddNode(node.moduleName, node.methodName)}
              >
                <span>{node.methodName}</span>
                <span className="comp-rp-context-menu__module">{node.moduleName}</span>
              </button>
            ))}
          </>
        )}
      </div>
    </div>
  );
};
