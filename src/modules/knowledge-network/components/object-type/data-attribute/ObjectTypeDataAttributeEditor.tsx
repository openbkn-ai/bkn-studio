/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import {
  BookOutlined,
  CompressOutlined,
  DeleteOutlined,
  DisconnectOutlined,
  EllipsisOutlined,
  EditOutlined,
  InfoCircleFilled,
  LockOutlined,
  MinusOutlined,
  NodeIndexOutlined,
  PlusOutlined,
  QuestionCircleOutlined,
  SearchOutlined,
  StarFilled,
  StarOutlined,
  TableOutlined,
} from "@ant-design/icons";
import { Alert, Checkbox, Dropdown, Empty, Input, Popover, Radio, Segmented, Tooltip } from "antd";
import type { MenuProps } from "antd";
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  forwardRef,
  memo,
} from "react";
import { useTranslation } from "react-i18next";

import { useAppServices } from "@/framework/context/use-app-services";
import { AppButton } from "@/framework/ui/common/AppButton";
import { DEFAULT_RESOURCE_COLOR } from "@/modules/knowledge-network/components/shared/ResourceColorSelect";
import { renderResourceIcon } from "@/modules/knowledge-network/components/shared/ResourceIconSelect";
import { listObjectTypeResourceFields } from "@/modules/knowledge-network/services/knowledge-network.service";
import type {
  ObjectTypeDataProperty,
  ObjectTypeDataSource,
  ObjectTypeResourceField,
} from "@/modules/knowledge-network/types/knowledge-network";
import {
  checkPropertyDeclarations,
  type PropertyDeclarationIssue,
} from "@/modules/knowledge-network/utils/property-declarations";

import {
  canBeDisplayKey,
  canBePrimaryKey,
  DATA_PROPERTY_NAME_PATTERN,
  validateObjectTypeDataProperties,
} from "./constants";
import { ObjectTypeDataAttributeFormDrawer } from "./ObjectTypeDataAttributeFormDrawer";
import {
  PropertyDeclarationIssues,
  type PropertyDeclarationRefusal,
} from "./PropertyDeclarationIssues";
import type { PropertyDeclarationContext } from "./PropertyDeclarationsSection";
import { isObjectTypeWithoutProperties } from "@/modules/knowledge-network/utils/object-type-without-properties";

import styles from "./ObjectTypeDataAttributeEditor.module.css";
import { ObjectTypeDataAttributePickModal } from "./ObjectTypeDataAttributePickModal";
import { ObjectTypeResourceDescriptionFillModal } from "./ObjectTypeResourceDescriptionFillModal";
import { ObjectTypeResourceSelectModal } from "./ObjectTypeResourceSelectModal";
import { FieldTypeIcon } from "./FieldTypeIcon";
import {
  applyResourceFieldDescriptions,
  applyDisplayKeySelection,
  applyPrimaryKeySelection,
  applyMappingFilter,
  areConnectionsEqual,
  areDataPropertiesEqual,
  areDataSourcesEqual,
  areStringArraysEqualAsSets,
  buildConnectionId,
  buildDescriptionFillCandidates,
  buildMappingAlignedLayout,
  countMappedProperties,
  isMappingBroken,
  filterPropertyRows,
  filterViewFieldRows,
  isMappedPropertyConnectionVisible,
  type ConnectionPoint,
  type MappingFilter,
} from "./object-type-data-attribute-editor.utils";

type ObjectTypeBasicInfo = {
  color: string;
  icon?: string;
  name: string;
};

/** What the BKN spec 3.0 declarations of the properties are edited against. */
export type ObjectTypeDeclarationEditing = Omit<PropertyDeclarationContext, "otherProperties"> & {
  /** A backend refusal of the declarations of the last save. */
  refusal?: PropertyDeclarationRefusal | null;
};

type ObjectTypeDataAttributeEditorProps = {
  basicValue: ObjectTypeBasicInfo;
  dataProperties: ObjectTypeDataProperty[];
  dataSource?: ObjectTypeDataSource;
  /** Edits the declarations of the properties as well; absent, they pass through unchanged. */
  declarations?: ObjectTypeDeclarationEditing;
  logicPropertyNames?: string[];
  networkId: string;
  /**
   * Reads a data resource's fields, for a caller whose resources are not the network's own, such
   * as a project's draft; absent, the network's resources are read.
   */
  readResourceFields?: (resourceId: string) => Promise<ObjectTypeResourceField[]>;
  /** The data resource is given and stays: it cannot be replaced or cleared here. */
  resourceFixed?: boolean;
  /**
   * Properties, by name, whose name, type and mapped field stay as given and which cannot be
   * removed, such as those a network already has; their display name, description and title stay
   * editable. Absent, every property is editable.
   */
  lockedProperties?: string[];
  /** The primary key stays as given: no property is added to or taken out of it here. */
  primaryKeyLocked?: boolean;
  /**
   * No property is added or removed here, as for an object whose wording alone may change: the
   * panel offers no way to add one, nor to clear them all. Absent, properties are added as usual.
   */
  addLocked?: boolean;
  /**
   * Every property must read a field of the resource, as a host refuses on saving one that reads
   * none: with every field read already, no property is offered to add. Absent, a property may
   * read no field and is always offered.
   */
  fieldRequired?: boolean;
  onChange: (value: {
    dataProperties: ObjectTypeDataProperty[];
    dataSource?: ObjectTypeDataSource;
  }) => void;
};

type OverflowTooltipTextProps = {
  className: string;
  text: string;
};

function OverflowTooltipText({ className, text }: OverflowTooltipTextProps) {
  const textRef = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);

  const handleOpenChange = useCallback((nextOpen: boolean) => {
    if (!nextOpen) {
      setOpen(false);
      return;
    }

    const element = textRef.current;
    setOpen(Boolean(element && element.scrollWidth > element.clientWidth));
  }, []);

  return (
    <Tooltip onOpenChange={handleOpenChange} open={open} title={text}>
      <span className={className} ref={textRef}>
        {text}
      </span>
    </Tooltip>
  );
}

export type ObjectTypeDataAttributeEditorHandle = {
  getDataProperties: () => Promise<{
    dataProperties: ObjectTypeDataProperty[];
    dataSource?: ObjectTypeDataSource;
  }>;
  validateFields: () => Promise<{
    dataProperties: ObjectTypeDataProperty[];
    dataSource?: ObjectTypeDataSource;
  }>;
};

const VIEW_PANEL_POS = { x: 150, y: 30 };
const DATA_PANEL_POS = { x: 760, y: 30 };
const PANEL_WIDTH = 360;
const PANEL_HEADER_HEIGHT = 49;
const PANEL_SEARCH_HEIGHT = 57;
const PANEL_ROW_HEIGHT = 52;
const PANEL_SECTION_DIVIDER_HEIGHT = 32;
const PANEL_EMPTY_HEIGHT = 96;
const CANVAS_MIN_HEIGHT = 560;
const CANVAS_STAGE_BOTTOM_PADDING = 64;
const CANVAS_STAGE_WIDTH = 1400;

function countUnmappedSectionDividers(
  rows: Array<{ section: "mapped" | "unmapped" }>,
  mappingFilter: MappingFilter,
) {
  if (mappingFilter !== "all") {
    return 0;
  }

  return rows.reduce((count, row, index) => {
    if (row.section === "unmapped" && (index === 0 || rows[index - 1]?.section === "mapped")) {
      return count + 1;
    }
    return count;
  }, 0);
}

type KeySelectOption = {
  label: string;
  value: string;
};

type PrimaryKeySelectProps = {
  onChange: (names: string[]) => void;
  options: KeySelectOption[];
  placeholder: string;
  value: string[];
};

type DisplayKeySelectProps = {
  onChange: (name: string) => void;
  options: KeySelectOption[];
  placeholder: string;
  value: string | null;
};

const PrimaryKeyPanel = memo(function PrimaryKeyPanel({
  onChange,
  options,
  placeholder,
  value,
}: PrimaryKeySelectProps) {
  if (options.length === 0) {
    return <div className={styles.keyPanelEmpty}>{placeholder}</div>;
  }

  return (
    <div className={styles.keyPopover}>
      <ul className={styles.keyPanelList}>
        {options.map((option) => {
          const checked = value.includes(option.value);
          return (
            <li key={option.value}>
              <label className={styles.keyPanelItem}>
                <Checkbox
                  checked={checked}
                  onChange={(event) => {
                    const nextValue = event.target.checked
                      ? [...value, option.value]
                      : value.filter((item) => item !== option.value);
                    onChange(nextValue);
                  }}
                />
                <span>{option.label}</span>
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
});

const DisplayKeyPanel = memo(function DisplayKeyPanel({
  onChange,
  options,
  placeholder,
  value,
}: DisplayKeySelectProps) {
  if (options.length === 0) {
    return <div className={styles.keyPanelEmpty}>{placeholder}</div>;
  }

  return (
    <div className={styles.keyPopover}>
      <Radio.Group
        className={styles.keyPanelRadioGroup}
        onChange={(event) => onChange(String(event.target.value))}
        value={value ?? ""}
      >
        <ul className={styles.keyPanelList}>
          <li key="__none__">
            <Radio value="">{placeholder}</Radio>
          </li>
          {options.map((option) => (
            <li key={option.value}>
              <Radio value={option.value}>{option.label}</Radio>
            </li>
          ))}
        </ul>
      </Radio.Group>
    </div>
  );
});

function isSupportedResourceFieldName(name: string) {
  return !name.startsWith("_") && !name.startsWith("@");
}

function normalizeProperties(properties: ObjectTypeDataProperty[]) {
  return properties.filter((item) => item.name.trim() && item.displayName.trim());
}

function buildMappedPropertiesFromViewFields(
  fields: ObjectTypeResourceField[],
  existingProperties: ObjectTypeDataProperty[] = [],
): ObjectTypeDataProperty[] {
  const existingByName = new Map(existingProperties.map((item) => [item.name, item]));
  const usedExistingNames = new Set<string>();

  const mappedProperties = fields.map((field) => {
    const existing = existingByName.get(field.name);
    if (existing) {
      usedExistingNames.add(existing.name);

      return {
        ...existing,
        incrementalKey: false,
        mappedField:
          existing.type === field.type
            ? {
                displayName: field.displayName,
                name: field.name,
                type: field.type,
              }
            : undefined,
      };
    }

    return {
      displayKey: false,
      displayName: field.displayName,
      incrementalKey: false,
      mappedField: {
        displayName: field.displayName,
        name: field.name,
        type: field.type,
      },
      name: field.name,
      primaryKey: false,
      type: field.type,
    };
  });

  const preservedProperties = existingProperties
    .filter((item) => !usedExistingNames.has(item.name))
    .map((item) => ({
      ...item,
      incrementalKey: false,
      mappedField: undefined,
    }));

  return [...mappedProperties, ...preservedProperties];
}

/**
 * The properties next, with what is locked kept as it is in current: a locked property keeps its
 * name, type and mapped field, and one left out comes back where it was; with the primary key
 * locked, every property keeps whether it is in it.
 */
function keepLocked(
  current: ObjectTypeDataProperty[],
  next: ObjectTypeDataProperty[],
  locked: ReadonlySet<string>,
  primaryKeyLocked: boolean,
): ObjectTypeDataProperty[] {
  if (!locked.size && !primaryKeyLocked) {
    return next;
  }
  const before = new Map(current.map((item) => [item.name, item]));
  const kept = next.map((item) => {
    const was = before.get(item.name);
    let value = item;
    if (was && locked.has(item.name)) {
      value = { ...value, mappedField: was.mappedField, type: was.type };
    }
    if (primaryKeyLocked) {
      value = { ...value, primaryKey: was?.primaryKey ?? false };
    }
    return value;
  });
  const names = new Set(kept.map((item) => item.name));
  current.forEach((item, index) => {
    if (locked.has(item.name) && !names.has(item.name)) {
      kept.splice(Math.min(index, kept.length), 0, item);
    }
  });
  return kept;
}

export const ObjectTypeDataAttributeEditor = forwardRef<
  ObjectTypeDataAttributeEditorHandle,
  ObjectTypeDataAttributeEditorProps
>(function ObjectTypeDataAttributeEditor(
  {
    basicValue,
    dataProperties,
    dataSource,
    declarations,
    logicPropertyNames = [],
    networkId,
    onChange,
    readResourceFields,
    resourceFixed = false,
    lockedProperties,
    addLocked = false,
    fieldRequired = false,
    primaryKeyLocked = false,
  },
  ref,
) {
  const { t } = useTranslation();
  const { message, modal } = useAppServices();
  const canvasRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const viewHandleRefs = useRef<Record<string, HTMLSpanElement | null>>({});
  const propertyHandleRefs = useRef<Record<string, HTMLSpanElement | null>>({});
  const fieldRequest = useRef(0);

  const [viewFields, setViewFields] = useState<ObjectTypeResourceField[]>([]);
  const [selectedViewId, setSelectedViewId] = useState(dataSource?.id ?? "");
  const [pendingViewField, setPendingViewField] = useState<ObjectTypeResourceField | null>(null);
  const [hoveredConnection, setHoveredConnection] = useState<string | null>(null);
  const [selectedConnectionId, setSelectedConnectionId] = useState<string | null>(null);
  const [mappingFilter, setMappingFilter] = useState<MappingFilter>("all");
  const [connections, setConnections] = useState<ConnectionPoint[]>([]);
  const [alertMessage, setAlertMessage] = useState("");
  const [declarationIssues, setDeclarationIssues] = useState<PropertyDeclarationIssue[]>([]);
  // The resource whose fields could not be read: the page says so instead of an empty list.
  const [fieldsFailedId, setFieldsFailedId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingProperty, setEditingProperty] = useState<ObjectTypeDataProperty | undefined>();
  const [descriptionFillModalOpen, setDescriptionFillModalOpen] = useState(false);
  const [pickModalOpen, setPickModalOpen] = useState(false);
  const [resourceModalOpen, setResourceModalOpen] = useState(false);
  const [fieldSearch, setFieldSearch] = useState("");
  const [propertySearch, setPropertySearch] = useState("");
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const [primaryKeyPopoverOpen, setPrimaryKeyPopoverOpen] = useState(false);
  const [displayKeyPopoverOpen, setDisplayKeyPopoverOpen] = useState(false);
  const panStartRef = useRef({ x: 0, y: 0, panX: 0, panY: 0 });

  const validProperties = useMemo(() => normalizeProperties(dataProperties), [dataProperties]);
  const lockedNames = useMemo(() => new Set(lockedProperties ?? []), [lockedProperties]);
  // A property stays where the host keeps it, or where only the wording may change: neither its
  // row nor "clear all" removes it.
  const removeLocked = (name: string) => addLocked || lockedNames.has(name);
  const descriptionFillCandidates = useMemo(
    () => buildDescriptionFillCandidates(dataProperties, viewFields),
    [dataProperties, viewFields],
  );

  const logicNameSet = useMemo(() => new Set(logicPropertyNames), [logicPropertyNames]);

  const selectedResource = useMemo(() => dataSource, [dataSource]);

  const primaryKeyNames = useMemo(
    () => validProperties.filter((item) => item.primaryKey).map((item) => item.name),
    [validProperties],
  );

  const displayKeyName = useMemo(
    () => validProperties.find((item) => item.displayKey)?.name ?? "",
    [validProperties],
  );

  const primaryKeyOptions = useMemo(
    () =>
      validProperties
        .filter((item) => canBePrimaryKey(item.type))
        .map((item) => ({
          label: item.displayName || item.name,
          value: item.name,
        })),
    [validProperties],
  );

  const displayKeyOptions = useMemo(
    () =>
      validProperties
        .filter((item) => canBeDisplayKey(item.type))
        .map((item) => ({
          label: item.displayName || item.name,
          value: item.name,
        })),
    [validProperties],
  );

  const filteredViewFields = useMemo(() => {
    const alignedLayout = buildMappingAlignedLayout(viewFields, dataProperties);
    const filteredByMapping = applyMappingFilter(alignedLayout.viewFieldRows, mappingFilter);
    const mappedPropertyByFieldName = new Map(
      dataProperties
        .filter((item) => item.mappedField)
        .map((item) => [item.mappedField!.name, item] as const),
    );

    return filterViewFieldRows(
      filteredByMapping,
      fieldSearch,
      mappedPropertyByFieldName,
      propertySearch,
    );
  }, [dataProperties, fieldSearch, mappingFilter, propertySearch, viewFields]);

  const filteredProperties = useMemo(() => {
    const alignedLayout = buildMappingAlignedLayout(viewFields, dataProperties);
    const filteredByMapping = applyMappingFilter(
      alignedLayout.propertyRows,
      fieldsFailedId ? "all" : mappingFilter,
    );
    const fieldByName = new Map(viewFields.map((field) => [field.name, field]));
    const mappedFieldByPropertyName = new Map(
      dataProperties
        .filter((item) => item.mappedField)
        .map((item) => [item.name, fieldByName.get(item.mappedField!.name)!] as const)
        .filter((entry): entry is [string, ObjectTypeResourceField] => Boolean(entry[1])),
    );

    return filterPropertyRows(
      filteredByMapping,
      propertySearch,
      mappedFieldByPropertyName,
      fieldsFailedId ? "" : fieldSearch,
    );
  }, [dataProperties, fieldSearch, fieldsFailedId, mappingFilter, propertySearch, viewFields]);

  const visibleViewFieldNames = useMemo(
    () => new Set(filteredViewFields.map((row) => row.item.name)),
    [filteredViewFields],
  );

  const visiblePropertyNames = useMemo(
    () => new Set(filteredProperties.map((row) => row.item.name)),
    [filteredProperties],
  );

  // Properties whose recorded field is gone from the resource: shown apart from unmapped ones.
  const brokenPropertyNames = useMemo(
    () => new Set(validProperties.filter(isMappingBroken).map((item) => item.name)),
    [validProperties],
  );

  const mappedPropertyCount = useMemo(
    () => countMappedProperties(validProperties) - brokenPropertyNames.size,
    [brokenPropertyNames, validProperties],
  );

  const mappingFilterOptions = useMemo(
    () => [
      { label: t("knowledgeNetwork.objectTypeMappingFilterAll"), value: "all" as const },
      { label: t("knowledgeNetwork.objectTypeMappingFilterMapped"), value: "mapped" as const },
      { label: t("knowledgeNetwork.objectTypeMappingFilterUnmapped"), value: "unmapped" as const },
    ],
    [t],
  );

  const selectConnection = useCallback((viewFieldName: string, propertyName: string) => {
    setSelectedConnectionId(buildConnectionId(viewFieldName, propertyName));
  }, []);

  const clearSelectedConnection = useCallback(() => {
    setSelectedConnectionId(null);
  }, []);

  const updateProperties = useCallback(
    (nextProperties: ObjectTypeDataProperty[], nextDataSource?: ObjectTypeDataSource) => {
      const resolvedDataSource = nextDataSource ?? dataSource;
      const resourceReplaced = resolvedDataSource?.id !== dataSource?.id;
      if (fieldsFailedId && !resourceReplaced) {
        return;
      }
      const normalized = keepLocked(
        dataProperties,
        nextProperties,
        lockedNames,
        primaryKeyLocked,
      ).map((item) => {
        // The backend's flag describes the mapping it read against the resource it read: a new
        // mapping, or any mapping once the resource is replaced, is not that one.
        const previous = dataProperties.find((candidate) => candidate.name === item.name);
        const { mappedFieldMissing, ...rest } = item;
        const stale =
          mappedFieldMissing &&
          (resourceReplaced || previous?.mappedField?.name !== item.mappedField?.name);
        return { ...(stale ? rest : item), incrementalKey: false };
      });

      if (
        areDataPropertiesEqual(dataProperties, normalized) &&
        areDataSourcesEqual(dataSource, resolvedDataSource)
      ) {
        return;
      }

      onChange({
        dataProperties: normalized,
        dataSource: resolvedDataSource,
      });
    },
    [dataProperties, dataSource, fieldsFailedId, lockedNames, onChange, primaryKeyLocked],
  );

  const clearPendingViewField = useCallback(() => {
    setPendingViewField(null);
    setAlertMessage((current) =>
      current === t("knowledgeNetwork.objectTypeClickToConnect") ? "" : current,
    );
  }, [t]);

  // A resource's fields as the canvas lists them; a read that fails throws.
  const readViewFields = useCallback(
    async (viewId: string) => {
      const fields = await (readResourceFields
        ? readResourceFields(viewId)
        : listObjectTypeResourceFields(networkId, viewId));
      return fields
        .filter((item) => isSupportedResourceFieldName(item.name))
        .map((item) => ({
          ...item,
          name: item.name.replace(/\./g, "_"),
        }));
    },
    [networkId, readResourceFields],
  );

  // The fields of the resource the object type is bound to. When they cannot be read the page says
  // so: not an empty table, and nothing is mapped against fields that are not known.
  const loadViewFields = useCallback(
    async (viewId: string) => {
      const request = ++fieldRequest.current;
      if (!viewId) {
        setViewFields([]);
        setFieldsFailedId(null);
        return;
      }
      try {
        const fields = await readViewFields(viewId);
        if (request !== fieldRequest.current) return;
        setViewFields(fields);
        setFieldsFailedId(null);
      } catch {
        if (request !== fieldRequest.current) return;
        setViewFields([]);
        setPendingViewField(null);
        setFieldsFailedId(viewId);
      }
    },
    [readViewFields],
  );

  const invalidateFieldRequest = useCallback(() => {
    fieldRequest.current++;
  }, []);

  useEffect(() => {
    if (dataSource?.id) {
      setSelectedViewId(dataSource.id);
    }
    void loadViewFields(dataSource?.id ?? "");
    return invalidateFieldRequest;
  }, [dataSource?.id, invalidateFieldRequest, loadViewFields]);

  const recalculateConnections = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      setConnections((current) => (current.length === 0 ? current : []));
      return;
    }

    const canvasRect = canvas.getBoundingClientRect();
    const nextConnections: ConnectionPoint[] = [];

    validProperties.forEach((property) => {
      if (
        !property.mappedField ||
        property.mappedFieldMissing ||
        !isMappedPropertyConnectionVisible(property, visibleViewFieldNames, visiblePropertyNames)
      ) {
        return;
      }

      const viewHandle = viewHandleRefs.current[property.mappedField.name];
      const propertyHandle = propertyHandleRefs.current[property.name];
      if (!viewHandle || !propertyHandle) {
        return;
      }

      const viewRect = viewHandle.getBoundingClientRect();
      const propertyRect = propertyHandle.getBoundingClientRect();

      nextConnections.push({
        propertyName: property.name,
        viewFieldName: property.mappedField.name,
        x1: viewRect.left + viewRect.width / 2 - canvasRect.left + canvas.scrollLeft,
        y1: viewRect.top + viewRect.height / 2 - canvasRect.top + canvas.scrollTop,
        x2: propertyRect.left + propertyRect.width / 2 - canvasRect.left + canvas.scrollLeft,
        y2: propertyRect.top + propertyRect.height / 2 - canvasRect.top + canvas.scrollTop,
      });
    });

    setConnections((current) =>
      areConnectionsEqual(current, nextConnections) ? current : nextConnections,
    );
  }, [validProperties, visiblePropertyNames, visibleViewFieldNames]);

  useLayoutEffect(() => {
    recalculateConnections();
    const timer = window.setTimeout(() => {
      recalculateConnections();
    }, 150);

    return () => window.clearTimeout(timer);
  }, [recalculateConnections, filteredProperties, filteredViewFields, zoom, pan]);

  const handlePrimaryKeysChange = useCallback(
    (names: string[]) => {
      if (areStringArraysEqualAsSets(names, primaryKeyNames)) {
        return;
      }
      const { changed, nextProperties } = applyPrimaryKeySelection(dataProperties, names);
      if (!changed) {
        return;
      }
      updateProperties(nextProperties);
    },
    [dataProperties, primaryKeyNames, updateProperties],
  );

  const handleDisplayKeyChange = useCallback(
    (name: string) => {
      if (name === displayKeyName) {
        return;
      }
      const { changed, nextProperties } = applyDisplayKeySelection(dataProperties, name);
      if (!changed) {
        return;
      }
      updateProperties(nextProperties);
    },
    [dataProperties, displayKeyName, updateProperties],
  );

  const primaryKeyPopoverContent = useMemo(
    () => (
      <PrimaryKeyPanel
        onChange={handlePrimaryKeysChange}
        options={primaryKeyOptions}
        placeholder={t("knowledgeNetwork.objectTypeKeyNotConfigured")}
        value={primaryKeyNames}
      />
    ),
    [handlePrimaryKeysChange, primaryKeyOptions, primaryKeyNames, t],
  );

  const displayKeyPopoverContent = useMemo(
    () => (
      <DisplayKeyPanel
        onChange={handleDisplayKeyChange}
        options={displayKeyOptions}
        placeholder={t("knowledgeNetwork.objectTypeKeyNotConfigured")}
        value={displayKeyName || null}
      />
    ),
    [displayKeyName, displayKeyOptions, handleDisplayKeyChange, t],
  );

  useEffect(() => {
    const handleResize = () => recalculateConnections();
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, [recalculateConnections]);

  useEffect(() => {
    if (!pendingViewField) {
      return undefined;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") {
        return;
      }
      clearPendingViewField();
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [clearPendingViewField, pendingViewField]);

  useImperativeHandle(
    ref,
    () => ({
      getDataProperties: () =>
        Promise.resolve({
          dataProperties,
          dataSource,
        }),
      validateFields: () =>
        new Promise((resolve, reject) => {
          setFieldSearch("");
          setPropertySearch("");

          const result = validateObjectTypeDataProperties(dataProperties, {
            dataSource,
            logicProperties: logicPropertyNames,
          });
          if (!result.valid) {
            setAlertMessage(t(`knowledgeNetwork.${result.messageKey}`));
            reject(new Error(result.messageKey));
            return;
          }

          const issues = declarations ? checkPropertyDeclarations(result.value) : [];
          setDeclarationIssues(issues);
          if (issues.length) {
            reject(new Error("propertyDeclarationIssues"));
            return;
          }

          setAlertMessage("");
          resolve({
            dataProperties: result.value,
            dataSource,
          });
        }),
    }),
    [dataProperties, dataSource, declarations, logicPropertyNames, t],
  );

  const handleSelectResource = async (view: ObjectTypeDataSource) => {
    setPendingViewField(null);
    setResourceModalOpen(false);

    let filteredFields: ObjectTypeResourceField[];
    try {
      filteredFields = await readViewFields(view.id);
    } catch {
      // The resource stays the one it was, with its fields and mappings: nothing was changed.
      setAlertMessage(t("knowledgeNetwork.objectTypeReplaceResourceFieldsFailed"));
      return;
    }
    invalidateFieldRequest();
    setSelectedViewId(view.id);
    setViewFields(filteredFields);
    setFieldsFailedId(null);
    const mappedProperties = buildMappedPropertiesFromViewFields(filteredFields, dataProperties);

    updateProperties(mappedProperties, view);
  };

  const handleClearResource = useCallback(() => {
    void modal.confirm({
      title: t("knowledgeNetwork.objectTypeClearResourceTitle"),
      content: t("knowledgeNetwork.objectTypeClearResourceDescription"),
      cancelText: t("common.cancel"),
      okText: t("common.ok"),
      onOk: () => {
        setSelectedViewId("");
        setViewFields([]);
        setPendingViewField(null);
        updateProperties(
          dataProperties.map((item) => ({ ...item, mappedField: undefined })),
          undefined,
        );
      },
    });
  }, [dataProperties, modal, t, updateProperties]);

  const selectPendingViewField = (field: ObjectTypeResourceField) => {
    if (pendingViewField?.name === field.name) {
      clearPendingViewField();
      return;
    }
    clearSelectedConnection();
    setPendingViewField(field);
    setAlertMessage(t("knowledgeNetwork.objectTypeClickToConnect"));
  };

  const handleViewFieldClick = (field: ObjectTypeResourceField, isMapped: boolean) => {
    if (isMapped) {
      const mappedProperty = validProperties.find(
        (item) => item.mappedField?.name === field.name && !item.mappedFieldMissing,
      );
      if (mappedProperty?.mappedField) {
        selectConnection(field.name, mappedProperty.name);
      }
      return;
    }

    selectPendingViewField(field);
  };

  const disconnectPropertyMapping = (name: string, event: React.MouseEvent) => {
    event.stopPropagation();
    const property = validProperties.find((item) => item.name === name);
    const connectionId = property?.mappedField
      ? buildConnectionId(property.mappedField.name, property.name)
      : null;
    if (property?.mappedField && selectedConnectionId === connectionId) {
      clearSelectedConnection();
    }
    if (hoveredConnection === connectionId) {
      setHoveredConnection(null);
    }
    if (connectionId) {
      setConnections((current) =>
        current.filter(
          (item) => buildConnectionId(item.viewFieldName, item.propertyName) !== connectionId,
        ),
      );
    }
    updateProperties(
      dataProperties.map((item) =>
        item.name === name ? { ...item, mappedField: undefined } : item,
      ),
    );
    void message.success(t("knowledgeNetwork.objectTypeMappingCleared"));
  };

  const openPropertyByName = (name: string) => {
    const property = dataProperties.find((item) => item.name === name);
    if (property && !logicNameSet.has(property.name)) {
      setEditingProperty(property);
      setDrawerOpen(true);
    }
  };

  const declarationContext = useMemo<PropertyDeclarationContext | undefined>(
    () =>
      declarations
        ? {
            canModifyValueTypes: declarations.canModifyValueTypes,
            networkId: declarations.networkId,
            otherProperties: dataProperties.filter((item) => item.name !== editingProperty?.name),
            reloadValueTypes: declarations.reloadValueTypes,
            valueTypes: declarations.valueTypes,
            valueTypesFailed: declarations.valueTypesFailed,
          }
        : undefined,
    [dataProperties, declarations, editingProperty?.name],
  );

  // Once shown, the problems follow the edits, so a fixed one goes away.
  useEffect(() => {
    setDeclarationIssues((current) =>
      current.length ? checkPropertyDeclarations(dataProperties) : current,
    );
  }, [dataProperties]);

  const editPropertyFromRow = (property: ObjectTypeDataProperty, event: React.MouseEvent) => {
    event.stopPropagation();
    if (logicNameSet.has(property.name)) {
      return;
    }
    setEditingProperty(property);
    setDrawerOpen(true);
  };

  const connectProperty = (property: ObjectTypeDataProperty) => {
    if (logicNameSet.has(property.name)) {
      return;
    }

    if (!pendingViewField) {
      setEditingProperty(property);
      setDrawerOpen(true);
      return;
    }

    if (lockedNames.has(property.name)) {
      void message.warning(t("knowledgeNetwork.objectTypePropertyLocked"));
      clearPendingViewField();
      return;
    }

    if (property.type !== pendingViewField.type) {
      void message.error(t("knowledgeNetwork.objectTypePropertyTypeMismatch"));
      return;
    }

    const duplicated = validProperties.some(
      (item) => item.name !== property.name && item.mappedField?.name === pendingViewField.name,
    );
    if (duplicated) {
      void message.error(t("knowledgeNetwork.objectTypePropertyDuplicateMapping"));
      return;
    }

    updateProperties(
      dataProperties.map((item) =>
        item.name === property.name
          ? {
              ...item,
              mappedField: {
                displayName: pendingViewField.displayName,
                name: pendingViewField.name,
                type: pendingViewField.type,
              },
            }
          : item,
      ),
    );
    clearPendingViewField();
  };

  const handlePropertyClick = (property: ObjectTypeDataProperty, isMapped: boolean) => {
    if (pendingViewField) {
      connectProperty(property);
      return;
    }

    if (isMapped && property.mappedField) {
      selectConnection(property.mappedField.name, property.name);
      return;
    }

    connectProperty(property);
  };

  const handleAddProperty = (property: ObjectTypeDataProperty) => {
    if (dataProperties.some((item) => item.name === property.name)) {
      void message.error(t("knowledgeNetwork.objectTypePropertyDuplicateName"));
      return;
    }
    if (dataProperties.some((item) => item.displayName === property.displayName)) {
      void message.error(t("knowledgeNetwork.objectTypePropertyDuplicateDisplayName"));
      return;
    }

    const nextProperties = dataProperties.map((item) => ({
      ...item,
      displayKey: property.displayKey && item.displayKey ? false : item.displayKey,
    }));

    updateProperties([{ ...property, incrementalKey: false }, ...nextProperties]);
  };

  const handleUpdateProperty = (property: ObjectTypeDataProperty, previousName: string) => {
    if (
      dataProperties.some(
        (item) => item.name !== previousName && item.displayName === property.displayName,
      )
    ) {
      void message.error(t("knowledgeNetwork.objectTypePropertyDuplicateDisplayName"));
      return;
    }

    const previous = dataProperties.find((item) => item.name === previousName);
    const typeChanged = previous?.type !== property.type;

    updateProperties(
      dataProperties.map((item) => {
        if (item.name !== previousName) {
          return {
            ...item,
            displayKey: property.displayKey && item.displayKey ? false : item.displayKey,
          };
        }

        return {
          ...property,
          incrementalKey: false,
          mappedField: typeChanged ? undefined : (property.mappedField ?? item.mappedField),
        };
      }),
    );
  };

  const handleAutoLine = () => {
    let addedCount = 0;
    const nextProperties = dataProperties.map((property) => {
      if (property.mappedField || logicNameSet.has(property.name)) {
        return property;
      }

      const matchedField = viewFields.find(
        (field) =>
          field.name === property.name &&
          field.displayName === property.displayName &&
          field.type === property.type,
      );

      if (!matchedField) {
        return property;
      }

      addedCount += 1;
      return {
        ...property,
        mappedField: {
          displayName: matchedField.displayName,
          name: matchedField.name,
          type: matchedField.type,
        },
      };
    });

    if (addedCount === 0) {
      return;
    }

    updateProperties(nextProperties);
    void message.success(t("knowledgeNetwork.objectTypeAutoLineSuccess", { count: addedCount }));
  };

  const handleDeleteProperty = (name: string) => {
    updateProperties(dataProperties.filter((item) => item.name !== name));
  };

  const handlePickAttributes = (fieldNames: string[]) => {
    // A field a property already reads, by its name or its mapping, is not added twice.
    const existingNames = new Set(dataProperties.map((item) => item.name));
    const mappedFields = new Set(
      dataProperties.map((item) => item.mappedField?.name).filter(Boolean),
    );
    const pickedFields = viewFields.filter((item) => fieldNames.includes(item.name));
    const nextProperties = [...dataProperties];
    let added = 0;

    pickedFields.forEach((field) => {
      if (existingNames.has(field.name) || mappedFields.has(field.name)) {
        return;
      }
      added += 1;

      nextProperties.push({
        displayKey: false,
        displayName: field.displayName,
        incrementalKey: false,
        mappedField: {
          displayName: field.displayName,
          name: field.name,
          type: field.type,
        },
        name: field.name,
        primaryKey: false,
        type: field.type,
      });
    });

    setPickModalOpen(false);
    if (!added) {
      // Nothing added is said, with why, rather than closing as if it had worked.
      void message.info(t("knowledgeNetwork.objectTypeSyncNothingAdded"));
      return;
    }
    updateProperties(nextProperties);
    void message.success(t("knowledgeNetwork.objectTypeSyncAdded", { count: added }));
  };

  const handleClearAllProperties = useCallback(() => {
    void modal.confirm({
      title: t("knowledgeNetwork.objectTypeClearAllPropertiesTitle"),
      content: t("knowledgeNetwork.objectTypeClearAllPropertiesDescription"),
      cancelText: t("common.cancel"),
      okText: t("common.ok"),
      onOk: () => {
        updateProperties([]);
      },
    });
  }, [modal, t, updateProperties]);

  const handleFillResourceDescriptions = useCallback(
    (propertyNames: string[]) => {
      const result = applyResourceFieldDescriptions(dataProperties, viewFields, propertyNames);
      if (!result.changed) {
        return;
      }

      updateProperties(result.nextProperties);
      setDescriptionFillModalOpen(false);
      void message.success(
        t("knowledgeNetwork.objectTypeDescriptionFillSuccess", {
          count: propertyNames.length,
        }),
      );
    },
    [dataProperties, message, t, updateProperties, viewFields],
  );

  const handleDeletePropertyFromRow = (name: string, event: React.MouseEvent) => {
    event.stopPropagation();
    handleDeleteProperty(name);
  };

  const togglePropertyPrimaryKey = (name: string, event: React.MouseEvent) => {
    event.stopPropagation();
    updateProperties(
      dataProperties.map((item) => ({
        ...item,
        primaryKey:
          item.name === name ? !item.primaryKey && canBePrimaryKey(item.type) : item.primaryKey,
      })),
    );
  };

  const togglePropertyDisplayKey = (name: string, event: React.MouseEvent) => {
    event.stopPropagation();
    updateProperties(
      dataProperties.map((item) => ({
        ...item,
        displayKey: item.name === name ? !item.displayKey && canBeDisplayKey(item.type) : false,
      })),
    );
  };

  const renderKeyValue = (value: string, emptyText: string) =>
    value ? (
      <span className={styles.infoValue}>{value}</span>
    ) : (
      <span className={styles.infoValueEmpty}>{emptyText}</span>
    );

  const renderInfoHint = (messageKey: string) => (
    <Tooltip title={t(messageKey)}>
      <QuestionCircleOutlined className={styles.infoHintIcon} />
    </Tooltip>
  );

  const viewPanelMenu = useMemo<MenuProps["items"]>(
    () => [
      {
        key: "replace",
        label: t("knowledgeNetwork.objectTypeReplaceResource"),
      },
      {
        key: "clear",
        label: t("knowledgeNetwork.objectTypeClearResource"),
      },
    ],
    [t],
  );

  const handleViewPanelMenuClick = useCallback(
    ({ key }: { key: string }) => {
      if (key === "replace") {
        setResourceModalOpen(true);
      }
      if (key === "clear") {
        handleClearResource();
      }
    },
    [handleClearResource],
  );

  const viewPanelMenuConfig = useMemo<MenuProps>(
    () => ({
      items: viewPanelMenu,
      onClick: handleViewPanelMenuClick,
    }),
    [handleViewPanelMenuClick, viewPanelMenu],
  );

  // With every field of the resource read already, no field is left to sync; where a property
  // must read a field, none can be added either. Said where it would be added, not on saving.
  const allFieldsMapped =
    Boolean(selectedViewId) &&
    viewFields.length > 0 &&
    viewFields.every((field) =>
      dataProperties.some(
        (property) => property.mappedField?.name === field.name || property.name === field.name,
      ),
    );
  const dataPanelAddMenu = useMemo<MenuProps["items"]>(
    () => [
      {
        disabled: fieldRequired && allFieldsMapped,
        key: "add",
        label: t("knowledgeNetwork.objectTypeManualCreateProperty"),
      },
      {
        disabled: !selectedViewId || allFieldsMapped,
        key: "pick",
        label: t("knowledgeNetwork.objectTypeSyncResourceFields"),
      },
      ...(allFieldsMapped
        ? [
            {
              disabled: true,
              key: "allMapped",
              label: t("knowledgeNetwork.objectTypeAllFieldsMapped"),
            },
          ]
        : []),
    ],
    [allFieldsMapped, fieldRequired, selectedViewId, t],
  );

  const handleDataPanelAddMenuClick = useCallback(({ key }: { key: string }) => {
    if (key === "add") {
      setEditingProperty(undefined);
      setDrawerOpen(true);
    }
    if (key === "pick") {
      setPickModalOpen(true);
    }
  }, []);

  const dataPanelAddMenuConfig = useMemo<MenuProps>(
    () => ({
      items: dataPanelAddMenu,
      onClick: handleDataPanelAddMenuClick,
    }),
    [dataPanelAddMenu, handleDataPanelAddMenuClick],
  );

  // Clearing removes only what may be removed: where every property stays, nothing would go. Said
  // where it would be cleared.
  const clearLocked =
    dataProperties.length > 0 && dataProperties.every((property) => removeLocked(property.name));
  const dataPanelMoreMenu = useMemo<MenuProps["items"]>(
    () => [
      {
        key: "fillDescriptions",
        label: t("knowledgeNetwork.objectTypeFillDescriptionsFromResource"),
      },
      {
        type: "divider",
      },
      {
        danger: !clearLocked,
        disabled: clearLocked,
        key: "clearAll",
        label: t("knowledgeNetwork.objectTypeClearAllProperties"),
      },
      ...(clearLocked
        ? [
            {
              disabled: true,
              key: "clearLocked",
              label: t("knowledgeNetwork.objectTypeClearAllLocked"),
            },
          ]
        : []),
    ],
    [clearLocked, t],
  );

  const handleDataPanelMoreMenuClick = useCallback(
    ({ key }: { key: string }) => {
      if (key === "fillDescriptions") {
        setDescriptionFillModalOpen(true);
      }
      if (key === "clearAll") {
        handleClearAllProperties();
      }
    },
    [handleClearAllProperties],
  );

  const dataPanelMoreMenuConfig = useMemo<MenuProps>(
    () => ({
      items: dataPanelMoreMenu,
      onClick: handleDataPanelMoreMenuClick,
    }),
    [dataPanelMoreMenu, handleDataPanelMoreMenuClick],
  );

  const showViewSearch = viewFields.length > 0 || fieldSearch.length > 0;
  const showDataSearch = dataProperties.length > 0 || propertySearch.length > 0;
  const viewSectionDividerCount = countUnmappedSectionDividers(filteredViewFields, mappingFilter);
  const dataSectionDividerCount = countUnmappedSectionDividers(filteredProperties, mappingFilter);
  const viewPanelHeight =
    PANEL_HEADER_HEIGHT +
    (showViewSearch ? PANEL_SEARCH_HEIGHT : 0) +
    (filteredViewFields.length > 0
      ? filteredViewFields.length * PANEL_ROW_HEIGHT +
        viewSectionDividerCount * PANEL_SECTION_DIVIDER_HEIGHT
      : PANEL_EMPTY_HEIGHT);
  const dataPanelHeight =
    PANEL_HEADER_HEIGHT +
    (showDataSearch ? PANEL_SEARCH_HEIGHT : 0) +
    (filteredProperties.length > 0
      ? filteredProperties.length * PANEL_ROW_HEIGHT +
        dataSectionDividerCount * PANEL_SECTION_DIVIDER_HEIGHT
      : PANEL_EMPTY_HEIGHT);
  const canvasStageHeight = Math.max(
    CANVAS_MIN_HEIGHT,
    VIEW_PANEL_POS.y + Math.max(viewPanelHeight, dataPanelHeight) + CANVAS_STAGE_BOTTOM_PADDING,
  );

  return (
    <div className={styles.root}>
      {fieldsFailedId ? (
        <Alert
          action={
            <AppButton onClick={() => void loadViewFields(fieldsFailedId)} size="small">
              {t("common.retry")}
            </AppButton>
          }
          banner
          message={t("knowledgeNetwork.objectTypeResourceFieldsFailed")}
          type="error"
        />
      ) : null}
      {alertMessage ? (
        <Alert
          banner
          closable
          message={alertMessage}
          onClose={() => {
            if (alertMessage === t("knowledgeNetwork.objectTypeClickToConnect")) {
              clearPendingViewField();
              return;
            }
            setAlertMessage("");
          }}
          type={alertMessage === t("knowledgeNetwork.objectTypeClickToConnect") ? "info" : "error"}
        />
      ) : null}
      {!alertMessage &&
      isObjectTypeWithoutProperties({
        dataProperties,
        dataSource,
        logicProperties: logicPropertyNames,
      }) ? (
        <Alert banner message={t("knowledgeNetwork.objectTypeNoDataPropertyHint")} type="info" />
      ) : null}
      {declarations ? (
        <PropertyDeclarationIssues
          issues={declarationIssues}
          onEditProperty={openPropertyByName}
          refusal={declarations.refusal}
        />
      ) : null}

      <div className={styles.infoBar}>
        <div className={styles.infoMain}>
          <span
            className={styles.infoIcon}
            style={{ backgroundColor: basicValue.color ?? DEFAULT_RESOURCE_COLOR }}
          >
            {renderResourceIcon(basicValue.icon)}
          </span>
          <span className={styles.infoName}>{basicValue.name}</span>
        </div>
        <div className={styles.infoRight}>
          <div className={styles.infoItem}>
            <BookOutlined className={styles.infoKeyIconPrimary} />
            <span className={styles.infoLabel}>{t("knowledgeNetwork.objectTypePrimaryKey")}</span>
            {renderInfoHint("knowledgeNetwork.objectTypePrimaryKeyTip")}
            <span className={styles.infoLabel}>:</span>
            <Popover
              content={
                primaryKeyLocked
                  ? t("knowledgeNetwork.objectTypePrimaryKeyLocked")
                  : primaryKeyPopoverOpen
                    ? primaryKeyPopoverContent
                    : null
              }
              destroyOnHidden
              onOpenChange={setPrimaryKeyPopoverOpen}
              open={primaryKeyPopoverOpen}
              trigger="click"
            >
              {primaryKeyNames.length > 1 ? (
                <span className={styles.countBadge}>{primaryKeyNames.length}</span>
              ) : (
                renderKeyValue(
                  validProperties.find((item) => item.name === primaryKeyNames[0])?.displayName ??
                    primaryKeyNames[0],
                  t("knowledgeNetwork.objectTypeKeyNotConfigured"),
                )
              )}
            </Popover>
          </div>
          <span className={styles.infoDivider} />
          <div className={styles.infoItem}>
            <StarFilled className={styles.infoKeyIconTitle} />
            <span className={styles.infoLabel}>
              {t("knowledgeNetwork.objectTypeDisplayKeyShort")}
            </span>
            {renderInfoHint("knowledgeNetwork.objectTypeDisplayKeyTip")}
            <span className={styles.infoLabel}>:</span>
            <Popover
              content={displayKeyPopoverOpen ? displayKeyPopoverContent : null}
              destroyOnHidden
              onOpenChange={setDisplayKeyPopoverOpen}
              open={displayKeyPopoverOpen}
              trigger="click"
            >
              {renderKeyValue(
                validProperties.find((item) => item.name === displayKeyName)?.displayName ??
                  displayKeyName,
                t("knowledgeNetwork.objectTypeKeyNotConfigured"),
              )}
            </Popover>
          </div>
        </div>
      </div>

      <div className={styles.mappingToolbar}>
        <Segmented<MappingFilter>
          disabled={Boolean(fieldsFailedId)}
          onChange={(value) => setMappingFilter(value)}
          options={mappingFilterOptions}
          value={mappingFilter}
        />
        {/* Without the fields there is no telling what maps them. */}
        {fieldsFailedId ? null : (
          <span className={styles.mappingSummary}>
            {t("knowledgeNetwork.objectTypeMappingSummary", {
              mapped: mappedPropertyCount,
              total: validProperties.length,
            })}
            {brokenPropertyNames.size > 0
              ? ` · ${t("knowledgeNetwork.objectTypeMappingBrokenCount", {
                  broken: brokenPropertyNames.size,
                })}`
              : ""}
          </span>
        )}
      </div>

      <div className={styles.canvasWrapper}>
        <div
          className={styles.canvas}
          onMouseDown={(event) => {
            if (event.button !== 0 || event.target !== event.currentTarget) {
              return;
            }
            clearSelectedConnection();
            setIsPanning(true);
            panStartRef.current = {
              x: event.clientX,
              y: event.clientY,
              panX: pan.x,
              panY: pan.y,
            };
          }}
          onMouseLeave={() => setIsPanning(false)}
          onMouseMove={(event) => {
            if (!isPanning) {
              return;
            }
            setPan({
              x: panStartRef.current.panX + event.clientX - panStartRef.current.x,
              y: panStartRef.current.panY + event.clientY - panStartRef.current.y,
            });
          }}
          onMouseUp={() => setIsPanning(false)}
          ref={canvasRef}
        >
          <svg
            className={styles.connectionLayer}
            style={{ height: canvasStageHeight, width: CANVAS_STAGE_WIDTH }}
          >
            {connections.map((item) => {
              const connectionId = buildConnectionId(item.viewFieldName, item.propertyName);
              const midX = (item.x1 + item.x2) / 2;
              const path = `M ${item.x1} ${item.y1} C ${midX} ${item.y1}, ${midX} ${item.y2}, ${item.x2} ${item.y2}`;
              const isHovered = hoveredConnection === connectionId;
              const isSelected = selectedConnectionId === connectionId;
              const isDimmed = Boolean(selectedConnectionId) && !isSelected && !isHovered;
              const className = [
                styles.connectionLine,
                isSelected ? styles.connectionLineSelected : "",
                isHovered ? styles.connectionLineHover : "",
                isDimmed ? styles.connectionLineDimmed : "",
              ]
                .filter(Boolean)
                .join(" ");
              return (
                <path
                  className={className}
                  d={path}
                  key={connectionId}
                  onClick={(event) => {
                    event.stopPropagation();
                    selectConnection(item.viewFieldName, item.propertyName);
                  }}
                  onMouseEnter={() => setHoveredConnection(connectionId)}
                  onMouseLeave={() => setHoveredConnection(null)}
                />
              );
            })}
          </svg>

          <div
            className={styles.canvasViewport}
            ref={viewportRef}
            style={{
              height: canvasStageHeight,
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              width: CANVAS_STAGE_WIDTH,
            }}
          >
            <div
              className={styles.panelNode}
              style={{ left: VIEW_PANEL_POS.x, top: VIEW_PANEL_POS.y, width: PANEL_WIDTH }}
            >
              <div className={styles.panelHeader}>
                <div className={styles.panelTitleBox}>
                  <span className={`${styles.panelIcon} ${styles.panelIconView}`}>
                    <TableOutlined />
                  </span>
                  <OverflowTooltipText
                    className={styles.panelTitle}
                    text={selectedResource?.name ?? t("knowledgeNetwork.objectTypeResource")}
                  />
                  <span className={styles.panelCount}>
                    {fieldsFailedId ? "—" : viewFields.length}
                  </span>
                </div>
                <div className={styles.panelActions}>
                  {viewFields.length > 0 ? (
                    <>
                      <Tooltip title={t("knowledgeNetwork.objectTypeSmartMatchingConnection")}>
                        <NodeIndexOutlined
                          className={styles.panelActionIcon}
                          onClick={(event) => {
                            event.stopPropagation();
                            handleAutoLine();
                          }}
                        />
                      </Tooltip>
                      {resourceFixed ? null : (
                        <Dropdown menu={viewPanelMenuConfig} trigger={["click"]}>
                          <EllipsisOutlined className={styles.panelActionIcon} />
                        </Dropdown>
                      )}
                    </>
                  ) : resourceFixed ? null : (
                    <PlusOutlined
                      className={styles.panelActionIcon}
                      onClick={() => setResourceModalOpen(true)}
                    />
                  )}
                </div>
              </div>

              {showViewSearch ? (
                <div className={styles.panelSearch}>
                  <Input
                    allowClear
                    onChange={(event) => setFieldSearch(event.target.value)}
                    placeholder={t("knowledgeNetwork.objectTypeSearchProperty")}
                    suffix={<SearchOutlined />}
                    value={fieldSearch}
                  />
                </div>
              ) : null}

              {viewFields.length > 0 ? (
                <div className={styles.panelContent}>
                  {filteredViewFields.length > 0 ? (
                    filteredViewFields.map((row, index) => {
                      const field = row.item;
                      const isActive = pendingViewField?.name === field.name;
                      // A mapping the backend found broken leaves its field free, as
                      // the property side shows it.
                      const mappedProperty = validProperties.find(
                        (item) => item.mappedField?.name === field.name && !item.mappedFieldMissing,
                      );
                      const isMapped = Boolean(mappedProperty);
                      const connectionId =
                        mappedProperty && isMapped
                          ? buildConnectionId(field.name, mappedProperty.name)
                          : null;
                      const isSelected =
                        connectionId !== null && selectedConnectionId === connectionId;
                      const isDimmed =
                        Boolean(selectedConnectionId) && isMapped && !isSelected && !isActive;
                      const showSectionDivider =
                        mappingFilter === "all" &&
                        row.section === "unmapped" &&
                        (index === 0 || filteredViewFields[index - 1]?.section === "mapped");
                      return (
                        <div key={field.name}>
                          {showSectionDivider ? (
                            <div className={styles.panelSectionDivider}>
                              {t("knowledgeNetwork.objectTypeMappingSectionUnmapped")}
                            </div>
                          ) : null}
                          <div
                            className={[
                              styles.panelItem,
                              styles.panelItemView,
                              isActive ? styles.panelItemHighlighted : "",
                              isMapped ? styles.panelItemMapped : "",
                              isSelected ? styles.panelItemSelected : "",
                              isDimmed ? styles.panelItemDimmed : "",
                            ]
                              .filter(Boolean)
                              .join(" ")}
                            onClick={() => handleViewFieldClick(field, isMapped)}
                          >
                            <div className={styles.itemContent}>
                              <FieldTypeIcon type={field.type} />
                              <div className={styles.itemText}>
                                <OverflowTooltipText
                                  className={styles.itemName}
                                  text={field.displayName}
                                />
                                <div className={styles.itemTechName}>
                                  <OverflowTooltipText
                                    className={styles.itemTechNameText}
                                    text={field.name}
                                  />
                                </div>
                              </div>
                            </div>
                            <span
                              className={`${styles.panelHandle} ${styles.panelHandleRight}`}
                              ref={(node) => {
                                viewHandleRefs.current[field.name] = node;
                              }}
                            />
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    <div className={styles.panelEmpty}>
                      <Empty description={t("knowledgeNetwork.objectTypePropertySearchEmpty")} />
                    </div>
                  )}
                </div>
              ) : null}
            </div>

            <div
              className={styles.panelNode}
              style={{ left: DATA_PANEL_POS.x, top: DATA_PANEL_POS.y, width: PANEL_WIDTH }}
            >
              <div className={styles.panelHeader}>
                <div className={styles.panelTitleBox}>
                  <span
                    className={styles.panelIcon}
                    style={{
                      backgroundColor: basicValue.color ?? DEFAULT_RESOURCE_COLOR,
                      borderRadius: 4,
                      color: "var(--color-text-inverse)",
                      fontSize: 14,
                      height: 20,
                      width: 20,
                    }}
                  >
                    {renderResourceIcon(basicValue.icon)}
                  </span>
                  <OverflowTooltipText className={styles.panelTitle} text={basicValue.name} />
                  <span className={styles.panelCount}>{validProperties.length}</span>
                </div>
                <div className={styles.panelActions}>
                  {addLocked || fieldsFailedId ? null : (
                    <Dropdown menu={dataPanelAddMenuConfig} trigger={["click"]}>
                      <PlusOutlined
                        aria-label={t("knowledgeNetwork.objectTypeAddDataProperty")}
                        className={styles.panelActionIcon}
                      />
                    </Dropdown>
                  )}
                  <Dropdown
                    disabled={Boolean(fieldsFailedId)}
                    menu={dataPanelMoreMenuConfig}
                    trigger={["click"]}
                  >
                    <EllipsisOutlined
                      aria-label={t("knowledgeNetwork.objectTypeMorePropertyActions")}
                      className={styles.panelActionIcon}
                    />
                  </Dropdown>
                </div>
              </div>

              {showDataSearch ? (
                <div className={styles.panelSearch}>
                  <Input
                    allowClear
                    onChange={(event) => setPropertySearch(event.target.value)}
                    placeholder={t("knowledgeNetwork.objectTypeSearchProperty")}
                    suffix={<SearchOutlined />}
                    value={propertySearch}
                  />
                </div>
              ) : null}

              {dataProperties.length > 0 ? (
                <div className={styles.panelContent}>
                  {filteredProperties.length > 0 ? (
                    filteredProperties.map((row, index) => {
                      const property = row.item;
                      const isBroken = brokenPropertyNames.has(property.name);
                      const isMapped = Boolean(property.mappedField) && !isBroken;
                      const connectionId =
                        property.mappedField && isMapped
                          ? buildConnectionId(property.mappedField.name, property.name)
                          : null;
                      const isSelected =
                        connectionId !== null && selectedConnectionId === connectionId;
                      const isDimmed = Boolean(selectedConnectionId) && isMapped && !isSelected;
                      const showSectionDivider =
                        !fieldsFailedId &&
                        mappingFilter === "all" &&
                        row.section === "unmapped" &&
                        (index === 0 || filteredProperties[index - 1]?.section === "mapped");
                      const hasInvalidName =
                        Boolean(property.name) && !DATA_PROPERTY_NAME_PATTERN.test(property.name);
                      return (
                        <div key={property.name || property.displayName}>
                          {showSectionDivider ? (
                            <div className={styles.panelSectionDivider}>
                              {t("knowledgeNetwork.objectTypeMappingSectionUnmapped")}
                            </div>
                          ) : null}
                          <div
                            className={[
                              styles.panelItem,
                              isMapped ? styles.panelItemMapped : "",
                              isSelected ? styles.panelItemSelected : "",
                              isDimmed ? styles.panelItemDimmed : "",
                            ]
                              .filter(Boolean)
                              .join(" ")}
                            onClick={
                              fieldsFailedId
                                ? undefined
                                : () => handlePropertyClick(property, isMapped)
                            }
                          >
                            <span
                              className={`${styles.panelHandle} ${styles.panelHandleLeft}`}
                              ref={(node) => {
                                if (property.name) {
                                  propertyHandleRefs.current[property.name] = node;
                                }
                              }}
                            />
                            <div className={styles.itemContent}>
                              <FieldTypeIcon type={property.type} />
                              <div className={styles.itemText}>
                                <OverflowTooltipText
                                  className={styles.itemName}
                                  text={property.displayName || property.name || "-"}
                                />
                                <div className={styles.itemTechName}>
                                  <OverflowTooltipText
                                    className={styles.itemTechNameText}
                                    text={property.name || "-"}
                                  />
                                  {fieldsFailedId && property.mappedField ? (
                                    <span
                                      className={styles.itemTechNameText}
                                      data-testid="saved-mapping-field"
                                    >
                                      {t("knowledgeNetwork.objectTypeSavedMappingField", {
                                        field: property.mappedField.name,
                                      })}
                                    </span>
                                  ) : isBroken && property.mappedField ? (
                                    <Tooltip
                                      title={t("knowledgeNetwork.objectTypeMappingBrokenHint", {
                                        field: property.mappedField.name,
                                      })}
                                    >
                                      <span className={styles.brokenMapping}>
                                        {t("knowledgeNetwork.objectTypeMappingBroken")}
                                        {": "}
                                        <span data-testid="broken-mapping-field">
                                          {property.mappedField.name}
                                        </span>
                                      </span>
                                    </Tooltip>
                                  ) : null}
                                  {hasInvalidName ? (
                                    <Tooltip
                                      title={t(
                                        "knowledgeNetwork.objectTypeDataPropertyNamePattern",
                                      )}
                                    >
                                      <InfoCircleFilled className={styles.invalidNameIcon} />
                                    </Tooltip>
                                  ) : null}
                                </div>
                              </div>
                            </div>
                            <div className={styles.itemIcons}>
                              <div className={styles.itemIconsStatus}>
                                {property.displayKey ? (
                                  <StarFilled className={styles.infoKeyIconTitle} />
                                ) : null}
                                {property.primaryKey ? (
                                  <BookOutlined className={styles.infoKeyIconPrimary} />
                                ) : null}
                              </div>
                              <div
                                className={styles.itemIconsActions}
                                hidden={Boolean(fieldsFailedId)}
                              >
                                <Tooltip title={t("knowledgeNetwork.objectTypeEditDataProperty")}>
                                  <EditOutlined
                                    className={styles.rowActionIcon}
                                    onClick={(event) => editPropertyFromRow(property, event)}
                                  />
                                </Tooltip>
                                {property.mappedField && !lockedNames.has(property.name) ? (
                                  <Tooltip title={t("knowledgeNetwork.objectTypeClearMapping")}>
                                    <DisconnectOutlined
                                      className={styles.rowActionIcon}
                                      onClick={(event) =>
                                        disconnectPropertyMapping(property.name, event)
                                      }
                                    />
                                  </Tooltip>
                                ) : null}
                                {canBeDisplayKey(property.type) ? (
                                  property.displayKey ? (
                                    <Tooltip
                                      title={t("knowledgeNetwork.objectTypeDisplayKeyShort")}
                                    >
                                      <StarFilled
                                        className={styles.rowActionIconActiveTitle}
                                        onClick={(event) =>
                                          togglePropertyDisplayKey(property.name, event)
                                        }
                                      />
                                    </Tooltip>
                                  ) : (
                                    <Tooltip
                                      title={t("knowledgeNetwork.objectTypeDisplayKeyShort")}
                                    >
                                      <StarOutlined
                                        className={styles.rowActionIcon}
                                        onClick={(event) =>
                                          togglePropertyDisplayKey(property.name, event)
                                        }
                                      />
                                    </Tooltip>
                                  )
                                ) : null}
                                {canBePrimaryKey(property.type) && !primaryKeyLocked ? (
                                  <Tooltip title={t("knowledgeNetwork.objectTypePrimaryKey")}>
                                    <BookOutlined
                                      className={
                                        property.primaryKey
                                          ? styles.rowActionIconActivePrimary
                                          : styles.rowActionIcon
                                      }
                                      onClick={(event) =>
                                        togglePropertyPrimaryKey(property.name, event)
                                      }
                                    />
                                  </Tooltip>
                                ) : null}
                                {removeLocked(property.name) ? (
                                  // A property the host keeps says what stays; one kept only as
                                  // wording alone may change says it cannot be removed.
                                  <Tooltip
                                    title={t(
                                      lockedNames.has(property.name)
                                        ? "knowledgeNetwork.objectTypePropertyLocked"
                                        : "knowledgeNetwork.objectTypePropertyKept",
                                    )}
                                  >
                                    <LockOutlined
                                      aria-label={t(
                                        lockedNames.has(property.name)
                                          ? "knowledgeNetwork.objectTypePropertyLocked"
                                          : "knowledgeNetwork.objectTypePropertyKept",
                                      )}
                                      className={styles.rowActionIcon}
                                    />
                                  </Tooltip>
                                ) : (
                                  <Tooltip title={t("common.delete")}>
                                    <DeleteOutlined
                                      className={styles.rowActionIcon}
                                      onClick={(event) =>
                                        handleDeletePropertyFromRow(property.name, event)
                                      }
                                    />
                                  </Tooltip>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    <div className={styles.panelEmpty}>
                      <Empty description={t("knowledgeNetwork.objectTypePropertySearchEmpty")} />
                    </div>
                  )}
                </div>
              ) : null}
            </div>
          </div>
        </div>

        <div className={styles.canvasControls}>
          <button
            aria-label={t("common.zoomIn")}
            className={styles.canvasControlButton}
            onClick={() => setZoom((current) => Math.min(2, current + 0.1))}
            type="button"
          >
            <PlusOutlined />
          </button>
          <button
            aria-label={t("common.zoomOut")}
            className={styles.canvasControlButton}
            onClick={() => setZoom((current) => Math.max(0.3, current - 0.1))}
            type="button"
          >
            <MinusOutlined />
          </button>
          <button
            aria-label={t("common.fitView")}
            className={styles.canvasControlButton}
            onClick={() => {
              setZoom(1);
              setPan({ x: 0, y: 0 });
            }}
            type="button"
          >
            <CompressOutlined />
          </button>
        </div>
      </div>

      <ObjectTypeDataAttributeFormDrawer
        declarationContext={declarationContext}
        onClose={() => {
          setDrawerOpen(false);
          setEditingProperty(undefined);
        }}
        onSubmit={(value) => {
          if (editingProperty) {
            handleUpdateProperty(value, editingProperty.name);
            return;
          }
          handleAddProperty(value);
        }}
        open={drawerOpen}
        primaryKeyLocked={primaryKeyLocked}
        property={editingProperty}
        typeLocked={Boolean(editingProperty && lockedNames.has(editingProperty.name))}
      />

      <ObjectTypeDataAttributePickModal
        fields={viewFields}
        onCancel={() => setPickModalOpen(false)}
        onOk={handlePickAttributes}
        open={pickModalOpen}
      />

      <ObjectTypeResourceDescriptionFillModal
        candidates={descriptionFillCandidates}
        onCancel={() => setDescriptionFillModalOpen(false)}
        onConfirm={handleFillResourceDescriptions}
        open={descriptionFillModalOpen}
      />

      <ObjectTypeResourceSelectModal
        networkId={networkId}
        onCancel={() => setResourceModalOpen(false)}
        onOk={(view) => {
          void handleSelectResource(view);
        }}
        open={resourceModalOpen}
        selectedId={selectedViewId}
      />
    </div>
  );
});
