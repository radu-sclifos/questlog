package com.radusclifos.questlog.entry.dto;

import com.radusclifos.questlog.shared.dto.PageDto;
import org.springframework.data.domain.Page;

public class LibraryPage extends PageDto<LibraryGroupDto> {

    public LibraryPage(Page<LibraryGroupDto> page) {
        super(page);
    }

}
