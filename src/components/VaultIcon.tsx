import React from 'react';
import {
  FileArchive,
  FileCode,
  FileImage,
  FileSpreadsheet,
  FileText,
  Folder,
} from 'lucide-react';
import { FileCategory } from '../types/vault';
import { resolveIconColorClass, resolveIconComponent } from '../services/iconLibrary';

interface VaultIconProps {
  kind: 'file' | 'folder';
  category?: FileCategory;
  customIcon?: string;
  customIconColor?: string;
  className?: string;
}

export const VaultIcon: React.FC<VaultIconProps> = ({
  kind,
  category = 'document',
  customIcon,
  customIconColor,
  className = 'w-4 h-4 shrink-0',
}) => {
  const colorClass = resolveIconColorClass(customIconColor);
  const CustomComponent = resolveIconComponent(customIcon);

  if (CustomComponent) {
    return <CustomComponent className={`${className} ${colorClass}`} />;
  }

  if (kind === 'folder') {
    return <Folder className={`${className} ${colorClass}`} />;
  }

  switch (category) {
    case 'image':
      return <FileImage className={`${className} ${colorClass}`} />;
    case 'spreadsheet':
      return <FileSpreadsheet className={`${className} ${colorClass}`} />;
    case 'code':
      return <FileCode className={`${className} ${colorClass}`} />;
    case 'archive':
      return <FileArchive className={`${className} ${colorClass}`} />;
    default:
      return <FileText className={`${className} ${colorClass}`} />;
  }
};
