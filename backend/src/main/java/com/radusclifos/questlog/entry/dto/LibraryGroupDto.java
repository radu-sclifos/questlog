package com.radusclifos.questlog.entry.dto;

import lombok.AllArgsConstructor;
import lombok.Getter;

import java.util.List;

@Getter
@AllArgsConstructor
public class LibraryGroupDto {

    private final EntryDto entry;
    private final boolean entryMatches;
    private final int addOnCount;
    private final List<EntryDto> addOns;

}
